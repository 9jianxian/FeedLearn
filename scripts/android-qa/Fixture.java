package io.feedlearn.qa.migration;

import android.content.*;
import android.database.*;
import android.graphics.*;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.*;

// Synthetic, private provider. Only the QA application receives read grants.
public final class Fixture extends ContentProvider {
    static final String QA="io.github.a9jianxian.feedlearn.qa";
    static final String AUTH="io.feedlearn.qa.migration.files";
    static final Uri PDF=DocumentsContract.buildDocumentUri(AUTH,"rc-original");
    static final Uri TREE=DocumentsContract.buildTreeDocumentUri(AUTH,"rc-notes");
    static final String NOTE="回归笔记.md";
    static final String NAME="升级验收.pdf";
    private static final int READ=Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final int PERSIST=READ|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION;
    public static final class Control extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent intent) {
            String mode=intent.getStringExtra("mode");
            File file=new File(c.getFilesDir(),NAME);
            File moved=new File(c.getFilesDir(),"moved.pdf");
            try {
                if ("grant".equals(mode)) {
                    PdfDocument pdf=new PdfDocument();
                    try (FileOutputStream out=new FileOutputStream(file)) {
                        PdfDocument.Page page=pdf.startPage(new PdfDocument.PageInfo.Builder(300,400,1).create());
                        page.getCanvas().drawText("FeedLearn QA",10,40,new Paint());
                        pdf.finishPage(page);
                        pdf.writeTo(out);
                    } finally { pdf.close(); }
                    try (FileOutputStream out=new FileOutputStream(new File(c.getFilesDir(),NOTE))) {
                        out.write("# QA\nOnly synthetic content.".getBytes("UTF-8"));
                    }
                    c.grantUriPermission(QA,PDF,PERSIST);
                    c.grantUriPermission(QA,TREE,PERSIST|Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                } else if ("move".equals(mode)) {
                    if (!file.renameTo(moved)) throw new IOException();
                } else if ("restore".equals(mode)) {
                    if (!moved.renameTo(file)) throw new IOException();
                } else if ("revoke".equals(mode)) {
                    c.revokeUriPermission(PDF,READ);
                    c.revokeUriPermission(TREE,READ);
                } else if (!"offline".equals(mode)) { return; }
                if (!c.getSharedPreferences("qa",0).edit().putBoolean("offline","offline".equals(mode)).commit()) throw new IOException();
                setResultCode(42);
            } catch (Exception e) { setResultCode(1); }
        }
    }
    private boolean offline(){return getContext().getSharedPreferences("qa",0).getBoolean("offline",false);}
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri u){return PDF.equals(u)?"application/pdf":"text/markdown";}
    @Override public Cursor query(Uri u,String[] projection,String selection,String[] args,String sort){
        if (offline()) return null;
        MatrixCursor cursor=new MatrixCursor(projection);
        if (PDF.equals(u)) {
            if(new File(getContext().getFilesDir(),NAME).exists())cursor.addRow(new Object[]{NAME});
        } else if (DocumentsContract.buildChildDocumentsUriUsingTree(TREE,"rc-notes").equals(u)) {
            cursor.addRow(new Object[]{"qa-note",NOTE,"text/markdown"});
        }
        return cursor;
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if (offline()||!"r".equals(mode)) throw new FileNotFoundException();
        String child=PDF.equals(uri)?NAME:DocumentsContract.buildDocumentUriUsingTree(TREE,"qa-note").equals(uri)?NOTE:null;
        if (child==null) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(new File(getContext().getFilesDir(),child), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String w,String[] args){throw new UnsupportedOperationException();}
    @Override public int delete(Uri u,String w,String[] args){throw new UnsupportedOperationException();}
}
