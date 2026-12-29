package io.feedlearn;

import android.app.Activity;
import android.app.Notification;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.PackageInfo;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.widget.Toast;
import java.util.concurrent.atomic.AtomicBoolean;
import android.content.*;
import android.database.Cursor;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.*;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.security.keystore.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

/** Android services called from the Rust adapter. Only the chooser runs on the UI thread. */
public final class Mobile extends Activity {
    /** Launcher shortcuts deliberately contain no library data. */
    public static final class ReadingWidget extends android.appwidget.AppWidgetProvider {
        @Override public void onUpdate(Context c, android.appwidget.AppWidgetManager manager, int[] ids) {
            String pkg = c.getPackageName();
            Intent launch = c.getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch == null) return;
            int layout = c.getResources().getIdentifier("feedlearn_widget", "layout", pkg);
            android.widget.RemoteViews views = new android.widget.RemoteViews(pkg, layout);
            for (String route : new String[]{"read", "review"}) {
                int id = c.getResources().getIdentifier("feedlearn_" + route, "id", pkg);
                Intent action = new Intent(Intent.ACTION_VIEW, Uri.parse("feedlearn://widget/" + route))
                        .setComponent(launch.getComponent()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                views.setOnClickPendingIntent(id, PendingIntent.getActivity(c, 0, action,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            }
            manager.updateAppWidget(ids, views);
        }
    }

    // Only forward the single granted content URI. The regular NSH share receiver
    // performs the provider checks and copies the document to its own cache.
    public static final class OpenDocument extends Activity {
        @Override protected void onCreate(Bundle state) {
            super.onCreate(state);
            try {
                Intent request = getIntent();
                Uri uri = request.getData();
                String type = request.getType();
                if (state != null || !Intent.ACTION_VIEW.equals(request.getAction()) || uri == null
                        || !"content".equals(uri.getScheme())
                        || !Arrays.asList("text/plain", "text/markdown", "text/x-markdown", "application/pdf").contains(type)
                        || (request.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0
                        || checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
                           != PackageManager.PERMISSION_GRANTED) return;
                Intent home = getPackageManager().getLaunchIntentForPackage(getPackageName());
                if (home == null) return;
                startActivity(new Intent(Intent.ACTION_SEND).setComponent(home.getComponent()).setType(type)
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP));
            } catch (RuntimeException ignored) {
                Toast.makeText(this, "FeedLearn · " + (Locale.getDefault().getLanguage().equals("zh")
                        ? "无法打开文件" : "Unable to open file"), Toast.LENGTH_SHORT).show();
            } finally {
                finish();
            }
        }
    }

    private static final long MIB = 1024L * 1024L;
    private static final String KEY = "feedlearn.dav.v1";
    private static final Object MIRROR = new Object();
    private static final Map<String, CompletableFuture<Selection>> requests = new ConcurrentHashMap<>();

    // A temporary SAF grant belongs to this Activity. Keep it alive until the
    // worker owns an open stream or a persistent tree grant, never the whole copy.
    private static final class Selection implements AutoCloseable {
        final Uri uri;
        private Mobile owner;
        Selection(Uri uri, Mobile owner) { this.uri = uri; this.owner = owner; }
        @Override public void close() {
            Mobile activity = owner;
            owner = null;
            if (activity != null) activity.runOnUiThread(new Runnable() {
                @Override public void run() { activity.finish(); }
            });
        }
        InputStream read(ContentResolver resolver) throws IOException {
            InputStream stream = resolver.openInputStream(uri);
            close();
            return stream;
        }
        OutputStream write(ContentResolver resolver) throws IOException {
            OutputStream stream = resolver.openOutputStream(uri, "wt");
            close();
            return stream;
        }
    }

    private static final AtomicBoolean showTasks = new AtomicBoolean();
    private static final String CHANNEL = "feedlearn.tasks";
    private static final int PROGRESS = 39;
    private static volatile Notification pending;
    private static boolean asked;

    private static synchronized void progress(Context c, JSONObject data) {
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        String title = data.optString("title");
        if (title.isEmpty()) {
            pending = null;
            manager.cancel(PROGRESS);
        } else {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "FeedLearn", NotificationManager.IMPORTANCE_LOW));
            Intent open = new Intent(c, Mobile.class).setAction("io.feedlearn.TASKS");
            PendingIntent tap = PendingIntent.getActivity(c, 39, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            int total = data.optInt("total");
            pending = new Notification.Builder(c, CHANNEL)
                .setContentTitle(title).setContentText(data.optString("detail"))
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setOngoing(true).setOnlyAlertOnce(true).setContentIntent(tap)
                .setProgress(total, data.optInt("done"), total <= 0)
                .setVisibility(Notification.VISIBILITY_PRIVATE).build();
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0) {
                if (!asked && !c.getSharedPreferences(CHANNEL, 0).getBoolean("asked", false)) {
                    asked = true;
                    c.startActivity(new Intent(c, Mobile.class).setAction("io.feedlearn.PERMISSION").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                }
            } else manager.notify(PROGRESS, pending);
        }
        String text = data.optString("toast");
        if (!text.isEmpty()) new Handler(Looper.getMainLooper()).post(new Runnable(){@Override public void run(){Toast.makeText(c.getApplicationContext(),text,Toast.LENGTH_SHORT).show();}});
    }

    @Override public void onRequestPermissionsResult(int code,String[] names,int[] grant) {
        super.onRequestPermissionsResult(code,names,grant);
        if (code == 39) {
            synchronized (Mobile.class) {
                if (grant.length > 0 && grant[0] == 0 && pending != null)
                    getSystemService(NotificationManager.class).notify(PROGRESS,pending);
            }
            finish();
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if ("io.feedlearn.INSTALL".equals(getIntent().getAction())) {
            int result=getIntent().getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
            if (result==PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent prompt=getIntent().getParcelableExtra(Intent.EXTRA_INTENT);
                if(prompt!=null)startActivity(prompt);
            } else if(result!=PackageInstaller.STATUS_SUCCESS) {
                Toast.makeText(this,"FeedLearn · 安装取消或失败",Toast.LENGTH_SHORT).show();
            }
            finish();
            return;
        }
        if ("io.feedlearn.TASKS".equals(getIntent().getAction())) {
            showTasks.set(true);
            Intent home = getPackageManager().getLaunchIntentForPackage(getPackageName());
            // Do not strand a document picker below the reader when returning via a notification.
            if (home != null) startActivity(home.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
            finish();
            return;
        }
        if ("io.feedlearn.PERMISSION".equals(getIntent().getAction())) {
            if (state == null) {
                getSharedPreferences(CHANNEL, 0).edit().putBoolean("asked", true).apply();
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 39);
            }
            return;
        }
        if (!requests.containsKey(getIntent().getStringExtra("id"))) { finish(); return; }
        if (state != null) return;
        String op = getIntent().getStringExtra("op");
        Intent intent;
        if ("folder".equals(op)) {
            intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        } else if ("log".equals(op)||"md".equals(op)) {
            intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("text/plain")
                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, "FeedLearn-"+System.currentTimeMillis()+"."+op);
        } else if (op.startsWith("image-")) {
            String ext = op.substring(6);
            intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .setType("image/" + ("jpg".equals(ext) ? "jpeg" : ext))
                .addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_TITLE, "FeedLearn-" + System.currentTimeMillis() + "." + ext);
        } else if ("export".equals(op)) {
            intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/zip")
                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, "FeedLearn-" + System.currentTimeMillis() + ".zip");
        } else {
            intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("pdf".equals(op) ? "application/pdf" : "*/*");
        }
        try { startActivityForResult(intent, 1); }
        catch (ActivityNotFoundException e) { deliver(Uri.EMPTY); }
    }

    private void deliver(Uri uri) {
        CompletableFuture<Selection> result = requests.get(getIntent().getStringExtra("id"));
        if (result == null || !result.complete(new Selection(uri, this))) finish();
    }
    @Override protected void onDestroy() {
        // A cleared chooser may never receive onActivityResult. Release its worker immediately.
        String id = getIntent().getStringExtra("id");
        if (isFinishing() && id != null) {
            CompletableFuture<Selection> request = requests.get(id);
            if (request != null) request.complete(new Selection(Uri.EMPTY, null));
        }
        super.onDestroy();
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        deliver(uri != null && "content".equals(uri.getScheme()) ? uri : Uri.EMPTY);
    }

    private static Selection choose(Context c, String op) throws Exception {
        if (Looper.myLooper() == Looper.getMainLooper()) throw new IOException();
        String id = UUID.randomUUID().toString();
        CompletableFuture<Selection> q = new CompletableFuture<>();
        requests.put(id, q);
        try {
            c.startActivity(new Intent(c, Mobile.class).putExtra("id", id).putExtra("op", op)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return q.get(10, TimeUnit.MINUTES);
        } catch (Exception error) {
            if (!q.cancel(false)) q.getNow(null).close();
            throw error;
        } finally { requests.remove(id); }
    }

    private static synchronized byte[] protect(byte[] input, boolean encrypt) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (encrypt && !store.containsAlias(KEY)) {
            KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
            gen.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            gen.generateKey();
        }
        Key key = store.getKey(KEY, null);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        if (!encrypt) {
            if (input.length < 28) throw new IOException();
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, input, 0, 12));
            return cipher.doFinal(input, 12, input.length - 12);
        }
        try {
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV(), data = cipher.doFinal(input);
            if (iv.length != 12) throw new IOException();
            byte[] out = Arrays.copyOf(iv, 12 + data.length);
            System.arraycopy(data, 0, out, 12, data.length);
            return out;
        } finally { Arrays.fill(input, (byte)0); }
    }

    private static byte[] render(JSONObject request) throws Exception {
        try (ParcelFileDescriptor file = ParcelFileDescriptor.open(new File(request.getString("file")), ParcelFileDescriptor.MODE_READ_ONLY);
             PdfRenderer pdf = new PdfRenderer(file);
             PdfRenderer.Page page = pdf.openPage(request.getInt("index"))) {
            JSONArray rect = request.optJSONArray("rect");
            float x = 0, y = 0, w = page.getWidth(), h = page.getHeight();
            if (rect != null) {
                x = w * (float)rect.getDouble(0);
                y = h * (float)rect.getDouble(1);
                w *= (float)rect.getDouble(2);
                h *= (float)rect.getDouble(3);
            }
            if (!(w > 0 && h > 0 && h/w >= .1 && h/w <= 10)) throw new IOException();
            float scale = Math.min((rect == null ? 1800 : 1500) / w, (rect == null ? 2800 : 2000) / h);
            Bitmap bmp = Bitmap.createBitmap(Math.round(scale*w), Math.round(scale*h), Bitmap.Config.ARGB_8888);
            try {
                bmp.eraseColor(Color.WHITE);
                Matrix transform = new Matrix();
                transform.setScale(scale,scale);
                transform.postTranslate(-x*scale,-y*scale);
                page.render(bmp, null, transform, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                ByteArrayOutputStream png = new ByteArrayOutputStream();
                if (!bmp.compress(Bitmap.CompressFormat.PNG, 100, png) || png.size() > 16*MIB) throw new IOException();
                return png.toByteArray();
            } finally { bmp.recycle(); }
        }
    }

    private static long copy(InputStream from, OutputStream to, long limit) throws IOException {
        if (from == null || to == null) throw new IOException();
        byte[] buffer = new byte[65536];
        long size = 0;
        for (int n; (n=from.read(buffer)) != -1;) {
            if ((size+=n) > limit) throw new IOException();
            to.write(buffer,0,n);
        }
        return size;
    }

    private static final class Mirror {
        final ContentResolver resolver;
        final Uri tree;
        final byte[] incoming=new byte[65536], local=new byte[65536];
        long available = 1024*MIB;
        int entries = 0;
        Mirror(ContentResolver r, Uri uri) { resolver = r; tree = uri; }
        // Size and timestamp only identify candidates. Providers can keep both
        // unchanged across edits, so verify the bytes before sharing an inode.
        boolean reuse(Uri source,File old,File target,long size,long modified) throws IOException {
            if(old==null || modified<=0 || size<0 || size>Math.min(available,32*MIB)
                    || !old.isFile() || old.length()!=size || old.lastModified()!=modified
                    || !old.getCanonicalFile().equals(old))return false;
            try(InputStream in=resolver.openInputStream(source);
                DataInputStream previous=new DataInputStream(new FileInputStream(old))){
                if(in==null)throw new IOException();
                long left=size;
                while(left>0){
                    int n=in.read(incoming,0,(int)Math.min(left,incoming.length));
                    if(n<=0)return false;
                    previous.readFully(local,0,n);
                    for(int i=0;i<n;i++)if(local[i]!=incoming[i])return false;
                    left-=n;
                }
                if(in.read()!=-1 || previous.read()!=-1)return false;
            }
            // Both names belong to private immutable snapshots on this device.
            // Never link a provider file or change the previous snapshot.
            try { android.system.Os.link(old.getPath(),target.getPath()); }
            catch(android.system.ErrnoException unsupported){return false;}
            available-=size;
            return true;
        }
        void scan(String parent, File dir, File previous, int depth) throws Exception {
            if (depth > 32 || !dir.mkdir()) throw new IOException();
            Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent);
            String[] cols = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE };
            Cursor result;
            try {
                result = resolver.query(list,new String[]{cols[0],cols[1],cols[2],Document.COLUMN_LAST_MODIFIED,Document.COLUMN_SIZE},null,null,null);
            } catch (IllegalArgumentException unsupported) {
                try {
                    result = resolver.query(list,new String[]{cols[0],cols[1],cols[2],Document.COLUMN_LAST_MODIFIED},null,null,null);
                } catch (IllegalArgumentException noDate) {
                    result = resolver.query(list,cols,null,null,null);
                }
            }
            try (Cursor cursor = result) {
                if (cursor == null || cursor.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING)) throw new IOException();
                while (cursor.moveToNext()) {
                    String id = cursor.getString(0), name = cursor.getString(1);
                    if (++entries > 20000 || name == null || name.isEmpty() || name.contains("/") || name.contains("\\")
                            || name.equals(".") || name.equals("..")) throw new IOException();
                    File target = new File(dir,name);
                    File old=previous==null?null:new File(previous,name);
                    if (Document.MIME_TYPE_DIR.equals(cursor.getString(2))) {
                        scan(id,target,old,depth+1);
                    } else if (name.toLowerCase(Locale.ROOT).endsWith(".pdf")) {
                        // Only the provider's child ID enters the private mirror.
                        // Resolve it under the same persisted tree grant on demand.
                        byte[] child=id.getBytes(StandardCharsets.UTF_8);
                        if (child.length>16384 || !target.createNewFile()) throw new IOException();
                        try (OutputStream out=new FileOutputStream(target)) { out.write(child); }
                        int date=cursor.getColumnIndex(Document.COLUMN_LAST_MODIFIED);
                        target.setLastModified(date<0||cursor.isNull(date)?0:Math.max(0,cursor.getLong(date)));
                    } else if (name.toLowerCase(Locale.ROOT).matches(".*[.](txt|md|markdown|png|jpg|jpeg|gif|webp)")) {
                        int date=cursor.getColumnIndex(Document.COLUMN_LAST_MODIFIED);
                        long modified=date<0||cursor.isNull(date)?0:Math.max(0,cursor.getLong(date));
                        int column=cursor.getColumnIndex(Document.COLUMN_SIZE);
                        long size=column<0||cursor.isNull(column)?-1:cursor.getLong(column);
                        Uri source=DocumentsContract.buildDocumentUriUsingTree(tree,id);
                        if(reuse(source,old,target,size,modified))continue;
                        if (!target.createNewFile()) throw new IOException();
                        try (InputStream in = resolver.openInputStream(source);
                             OutputStream out = new FileOutputStream(target)) {
                            available -= copy(in,out,Math.min(available,32*MIB));
                        }
                        target.setLastModified(modified);
                    }
                }
            }
        }
    }

    private static void discard(File dir) {
        File[] children = dir.listFiles();
        if (children != null) for (File child : children) discard(child);
        dir.delete();
    }
    private static byte[] path(File file) { return file.getAbsolutePath().getBytes(StandardCharsets.UTF_8); }

    // Only published, private mirrors may be refreshed. Never traverse an arbitrary restored path.
    private static byte[] mirror(Context c, Uri uri, String previous) throws Exception {
        synchronized (MIRROR) {
            SharedPreferences grants = c.getSharedPreferences("trees", Context.MODE_PRIVATE);
            if (previous != null) {
                String saved = grants.getString(previous, null);
                if (saved == null) throw new IOException();
                uri = Uri.parse(saved);
            }
            File parent = new File(c.getFilesDir().getCanonicalFile(),"trees/" + UUID.nameUUIDFromBytes(uri.toString().getBytes(StandardCharsets.UTF_8)));
            if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException();
            String id = DocumentsContract.getTreeDocumentId(uri);
            String leaf = id.substring(Math.max(id.lastIndexOf('/'),id.lastIndexOf(':'))+1);
            if (leaf.isEmpty() || leaf.contains("\\") || leaf.startsWith(".")) leaf = "Notes";
            File root = new File(parent,leaf), temp = new File(parent,".new"), old = new File(parent,".old");
            if (previous != null && !previous.equals(root.getAbsolutePath())) throw new IOException();
            if (old.exists() && !root.exists() && !old.renameTo(root)) throw new IOException();
            discard(temp);
            discard(old);
            try {
                new Mirror(c.getContentResolver(),uri).scan(id,temp,root.isDirectory()?root:null,0);
                if (root.exists() && !root.renameTo(old)) throw new IOException();
                if (!temp.renameTo(root)) { old.renameTo(root); throw new IOException(); }
                discard(old);
                if (!grants.edit().putString(root.getAbsolutePath(),uri.toString()).commit()) throw new IOException();
                return path(root);
            } finally { discard(temp); }
        }
    }

    private static boolean stableUpdates(Context context) throws Exception {
        if (!"io.github.a9jianxian.feedlearn".equals(context.getPackageName())) return false;
        PackageInfo me=context.getPackageManager().getPackageInfo(context.getPackageName(),PackageManager.GET_SIGNATURES);
        if(me.signatures==null||me.signatures.length!=1)return false;
        byte[] fingerprint=java.security.MessageDigest.getInstance("SHA-256").digest(me.signatures[0].toByteArray());
        StringBuilder hex=new StringBuilder();
        for(byte b:fingerprint)hex.append(String.format(java.util.Locale.ROOT,"%02X",b&255));
        return ReleaseIdentity.CERTIFICATE.equals(hex.toString());
    }
    private static byte[] install(Context c, byte[] apk) throws Exception {
        PackageManager manager=c.getPackageManager();
        File file=File.createTempFile("release-", ".apk",c.getCacheDir());
        try {
            try(FileOutputStream out=new FileOutputStream(file)){out.write(apk);}
            PackageInfo update=manager.getPackageArchiveInfo(file.getAbsolutePath(),PackageManager.GET_SIGNATURES);
            PackageInfo me=manager.getPackageInfo(c.getPackageName(),PackageManager.GET_SIGNATURES);
            if(update==null||!me.packageName.equals(update.packageName)||update.versionCode<=me.versionCode||
               me.signatures==null||me.signatures.length==0||!Arrays.equals(me.signatures,update.signatures))return new byte[0];
        } finally {file.delete();}
        if(!manager.canRequestPackageInstalls()){
            c.startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return new byte[]{2};
        }
        PackageInstaller installer=manager.getPackageInstaller();
        PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        int id=installer.createSession(params);
        try(PackageInstaller.Session session=installer.openSession(id)){
            try(OutputStream out=session.openWrite("base.apk",0,apk.length)){out.write(apk);session.fsync(out);}
            Intent callback=new Intent(c,Mobile.class).setAction("io.feedlearn.INSTALL");
            int flags=PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0);
            session.commit(PendingIntent.getActivity(c,id,callback,flags).getIntentSender());
        } catch(Exception e){installer.abandonSession(id);throw e;}
        return new byte[]{1};
    }


    // The picker grants read access to one document. Keep URIs in private preferences,
    // never in a library backup. Pending selections are not active links.
    private static final Map<String,Uri> pendingDocs = new HashMap<>();
    private static SharedPreferences documents(Context c) {
        return c.getSharedPreferences("original-documents",MODE_PRIVATE);
    }
    private static synchronized void releaseUnused(Context c, Uri uri) {
        if (uri==null || pendingDocs.containsValue(uri) ||
                documents(c).getAll().containsValue(uri.toString())) return;
        try { c.getContentResolver().releasePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION); }
        catch (SecurityException ignored) { }
    }
    private static synchronized String stage(Context c, Uri uri, String kind) {
        try {
            c.getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException denied) { return ""; }
        String token="saf:"+kind+"-"+UUID.randomUUID();
        pendingDocs.put(token,uri);
        return token;
    }
    private static synchronized Uri documentUri(Context c, String token) {
        return documentUri(c,token,null);
    }
    private static synchronized Uri documentUri(Context c, String token, byte[] status) {
        if(token.startsWith("saf:child:")){
            if(status!=null)status[0]=2;
            try {
                File child=new File(token.substring(10)).getCanonicalFile();
                File base=new File(c.getFilesDir(),"trees").getCanonicalFile();
                if(!child.getPath().startsWith(base.getPath()+File.separator))return null;
                SharedPreferences trees=c.getSharedPreferences("trees",Context.MODE_PRIVATE);
                java.util.ArrayDeque<String> names=new java.util.ArrayDeque<>();
                String grant=null;
                for(File cur=child;cur!=null && !cur.equals(base);cur=cur.getParentFile()){
                    grant=trees.getString(cur.getPath(),null);
                    if(grant!=null)break;
                    names.addFirst(cur.getName());
                }
                if(grant==null || names.isEmpty() || names.size()>64)return null;
                Uri tree=Uri.parse(grant);
                ContentResolver resolver=c.getContentResolver();
                boolean allowed=false;
                for(UriPermission p:resolver.getPersistedUriPermissions())
                    if(p.isReadPermission() && tree.equals(p.getUri()))allowed=true;
                if(!allowed)return null;
                String parent=DocumentsContract.getTreeDocumentId(tree);
                for(String name:names){
                    Uri siblings=DocumentsContract.buildChildDocumentsUriUsingTree(tree,parent);
                    String found=null;
                    try(Cursor rows=resolver.query(siblings,new String[]{Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME},null,null,null)){
                        if(rows==null || rows.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING))return null;
                        while(rows.moveToNext())if(name.equals(rows.getString(1))){
                            if(found!=null)return null;
                            found=rows.getString(0);
                        }
                    }
                    if(found==null){
                        if(status!=null)status[0]=3;
                        return null;
                    }
                    parent=found;
                }
                return DocumentsContract.buildDocumentUriUsingTree(tree,parent);
            }catch(Exception ignored){return null;}
        }
        if(token.startsWith("saf:tree:")){
            try {
                File marker=new File(token.substring(9)).getCanonicalFile();
                File base=new File(c.getFilesDir(),"trees").getCanonicalFile();
                if(!marker.getPath().startsWith(base.getPath()+File.separator)
                    || !marker.getName().toLowerCase(Locale.ROOT).endsWith(".pdf")
                    || !marker.isFile() || marker.length()<1 || marker.length()>16384)return null;
                File root=marker.getParentFile();
                SharedPreferences trees=c.getSharedPreferences("trees",Context.MODE_PRIVATE);
                while(root!=null && !root.equals(base)){
                    String value=trees.getString(root.getPath(),null);
                    if(value!=null){
                        Uri tree=Uri.parse(value);
                        for(android.content.UriPermission grant:c.getContentResolver().getPersistedUriPermissions()){
                            if(grant.isReadPermission() && tree.equals(grant.getUri())){
                                byte[] bytes=new byte[(int)marker.length()];
                                try(java.io.DataInputStream in=new java.io.DataInputStream(new java.io.FileInputStream(marker))){in.readFully(bytes);}
                                return DocumentsContract.buildDocumentUriUsingTree(tree,new String(bytes,StandardCharsets.UTF_8));
                            }
                        }
                        return null;
                    }
                    root=root.getParentFile();
                }
            }catch(Exception ignored){return null;}
            return null;
        }
        Uri staged=pendingDocs.get(token);
        if(staged!=null)return staged;
        String value=documents(c).getString(token,null);
        if(value==null)return null;
        Uri uri=Uri.parse(value);
        for(UriPermission grant:c.getContentResolver().getPersistedUriPermissions())
            if(grant.isReadPermission() && grant.getUri().equals(uri))return uri;
        return null;
    }
    private static synchronized byte[] commitDocument(Context c,JSONObject cmd)throws Exception{
        String key=cmd.getString("key"), token=cmd.optString("token","");
        if(!key.matches("saf:[a-f0-9]{64}"))throw new IOException();
        if(token.equals(key))return new byte[]{1};
        SharedPreferences prefs=documents(c);
        String previous=prefs.getString(key,null);
        SharedPreferences.Editor edit=prefs.edit();
        if(token.isEmpty())edit.remove(key);
        else {
            Uri selected=pendingDocs.get(token);
            if(selected==null)throw new IOException();
            edit.putString(key,selected.toString());
        }
        if(!edit.commit())throw new IOException();
        pendingDocs.remove(token);
        if(previous!=null)releaseUnused(c,Uri.parse(previous));
        return new byte[]{1};
    }
    private static synchronized byte[] cancelDocument(Context c,String token) {
        releaseUnused(c,pendingDocs.remove(token));
        return new byte[0];
    }
    private static void streamDocument(Context c,Uri uri,String target,long limit) throws Exception {
        File file=new File(target);
        if (!c.getCacheDir().getCanonicalFile().equals(file.getCanonicalFile().getParentFile()))throw new IOException();
        try(InputStream in=c.getContentResolver().openInputStream(uri);
            OutputStream out=new FileOutputStream(file)){copy(in,out,limit);}
    }
    // Called by the picker worker only. A provider that omits dates still works.
    private static long documentModified(Context c,Uri uri) {
        if(uri!=null)try(Cursor rows=c.getContentResolver().query(uri,new String[]{Document.COLUMN_LAST_MODIFIED},null,null,null)){
            if(rows!=null&&rows.moveToFirst()){
                int column=rows.getColumnIndex(Document.COLUMN_LAST_MODIFIED);
                if(column>=0&&!rows.isNull(column))return Math.max(0,rows.getLong(column)/1000);
            }
        }catch(RuntimeException unavailable){return 0;}
        return 0;
    }
    private static byte[] selectDocument(Context c,JSONObject cmd,Selection picked) throws Exception{
        ContentResolver resolver=c.getContentResolver();
        String name;
        try(Cursor cursor=resolver.query(picked.uri,new String[]{Document.COLUMN_DISPLAY_NAME},null,null,null)){
            if(cursor==null||!cursor.moveToFirst())throw new IOException();
            name=cursor.getString(0);
        }
        if(name==null || name.contains("/") || name.contains("\\") ||
            !name.toLowerCase(Locale.ROOT).matches(".+[.](txt|md|markdown|pdf)"))throw new IOException();
        boolean pdf=name.toLowerCase(Locale.ROOT).endsWith(".pdf");
        streamDocument(c,picked.uri,cmd.getString("file"),(pdf?128:5)*MIB);
        String token=stage(c,picked.uri,"import");
        return new JSONObject().put("name",name).put("token",token).put("modified",documentModified(c,picked.uri)).toString().getBytes(StandardCharsets.UTF_8);
    }

    // Lexical address of an imported ExternalStorage document. Do not query
    // a provider, open the target or turn an opaque document ID into a path.
    @SuppressWarnings("deprecation")
    private static byte[] linkPath(Context context, JSONObject command) {
        boolean tree=command.has("tree");
        SharedPreferences prefs=tree?context.getSharedPreferences("trees",Context.MODE_PRIVATE):documents(context);
        String value=prefs.getString(command.optString(tree?"tree":"token"),null);
        if(value==null)return new byte[0];
        try {
            Uri uri=Uri.parse(value);
            if(!"com.android.externalstorage.documents".equals(uri.getAuthority()))return new byte[0];
            String id=tree?DocumentsContract.getTreeDocumentId(uri):DocumentsContract.getDocumentId(uri);
            int split=id.indexOf(':');
            if(split<=0)return new byte[0];
            String volume=id.substring(0,split), file=id.substring(split+1);
            String root;
            if("primary".equalsIgnoreCase(volume))root=Environment.getExternalStorageDirectory().getAbsolutePath();
            else if(volume.matches("[0-9a-fA-F]{4}-[0-9a-fA-F]{4}"))root="/storage/"+volume;
            else return new byte[0];
            return (root+"/"+file).getBytes(StandardCharsets.UTF_8);
        } catch(IllegalArgumentException invalid) {
            return new byte[0];
        }
    }

    public static byte[] run(Context context, String raw, byte[] bytes) throws Exception {
        JSONObject command = new JSONObject(raw);
        String op = command.getString("op");
        switch (op) {
            case "memoryClass": {
                android.app.ActivityManager manager=(android.app.ActivityManager)context.getSystemService(Context.ACTIVITY_SERVICE);
                android.app.ActivityManager.MemoryInfo info=new android.app.ActivityManager.MemoryInfo();
                manager.getMemoryInfo(info);
                long headroom=Math.max(0,info.availMem-info.threshold)/MIB;
                long mb=manager.isLowRamDevice()||info.lowMemory?0:Math.min(headroom,manager.getMemoryClass());
                return Long.toString(mb).getBytes(StandardCharsets.UTF_8);
            }
            case "linkPath": return linkPath(context,command);
            case "documentCommit": return commitDocument(context,command);
            case "documentCancel": return cancelDocument(context,command.getString("token"));
            // Only the explicit, off-main-thread original-file audit queries
            // the provider. An empty cursor and a lost grant are distinct.
            case "documentStatus": {
                String token=command.getString("token");
                byte[] status={0};
                Uri uri=documentUri(context,token,status);
                if(uri==null)return status[0]!=0?status:new byte[]{(byte)(documents(context).contains(token)?2:0)};
                try(android.database.Cursor rows=context.getContentResolver().query(uri,
                        new String[]{android.provider.OpenableColumns.DISPLAY_NAME},null,null,null)){
                    if(rows!=null && !rows.moveToFirst())return new byte[]{3};
                } catch(SecurityException denied){return new byte[]{2};}
                catch(RuntimeException unavailable){/* Try the normal read for providers without metadata. */}
                return new byte[]{1};
            }
            case "treeKnown": {
                String treeUri=context.getSharedPreferences("trees",Context.MODE_PRIVATE).getString(command.getString("root"),null);
                if(treeUri!=null)for(android.content.UriPermission grant:context.getContentResolver().getPersistedUriPermissions())
                    if(grant.isReadPermission() && grant.getUri().equals(Uri.parse(treeUri)))return new byte[]{1};
                return new byte[]{0};
            }
            case "documentKnown": return new byte[]{(byte)(documentUri(context,command.getString("token"))!=null?1:0)};
            case "documentView": {
                Uri uri=documentUri(context,command.getString("token"));
                if(uri==null || !"content".equals(uri.getScheme()))throw new IOException();
                Intent view = new Intent(Intent.ACTION_VIEW);
                view.setDataAndType(uri,command.getBoolean("pdf")?"application/pdf":"text/plain");
                view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(view);
                return new byte[]{1};
            }
            case "documentModified":
                return Long.toString(documentModified(context,documentUri(context,command.getString("token")))).getBytes(StandardCharsets.UTF_8);
            case "documentRead": {
                Uri uri=documentUri(context,command.getString("token"));
                if(uri==null)throw new IOException();
                streamDocument(context,uri,command.getString("file"),command.getLong("limit"));
                return new byte[]{1};
            }
            case "stableUpdates": return new byte[]{(byte)(stableUpdates(context)?1:0)};
            case "install": return stableUpdates(context)?install(context,bytes):new byte[0];
            case "progress": progress(context, command); return new byte[0];
            case "taskTap": return new byte[]{(byte)(showTasks.getAndSet(false)?1:0)};
            case "open": case "seal": return protect(bytes, op.equals("seal"));
            case "cache": return path(context.getCacheDir().getCanonicalFile());
            case "render": return render(command);
            case "refresh": return mirror(context,null,command.getString("root"));
        }
        try (Selection selected = choose(context,op)) {
            if (Uri.EMPTY.equals(selected.uri)) return new byte[0];
            if ("log".equals(op)||"md".equals(op)||op.startsWith("image-")) {
                try (OutputStream out = selected.write(context.getContentResolver())) {
                    out.write(bytes);
                }
                return new byte[]{1};
            }
            return transfer(context, command, op, selected);
        } catch (Exception error) {
            android.util.Log.w("FeedLearn", op + " failed: " + error.getClass().getSimpleName());
            throw error;
        }
    }

    private static byte[] transfer(Context context, JSONObject command, String op, Selection selected) throws Exception {
        Uri uri = selected.uri;
        ContentResolver resolver = context.getContentResolver();
        if ("folder".equals(op)) {
            resolver.takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
            selected.close();
            return mirror(context,uri,null);
        }
        if ("document".equals(op)) return selectDocument(context,command,selected);
        if ("pdf".equals(op)) {
            String token=stage(context,uri,"page");
            if(token.isEmpty())throw new IOException();
            return token.getBytes(StandardCharsets.UTF_8);
        }
        File zip = new File(command.getString("file"));
        if ("export".equals(op)) {
            try (InputStream in = new FileInputStream(zip); OutputStream out = selected.write(resolver)) {
                copy(in,out,Long.MAX_VALUE);
            }
        } else if ("restore".equals(op)) {
            try (InputStream in = selected.read(resolver); OutputStream out = new FileOutputStream(zip)) {
                copy(in,out,8L*1024*MIB);
            }
        } else throw new IOException();
        return new byte[]{1};
    }
}
