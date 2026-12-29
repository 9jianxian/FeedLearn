package io.feedlearn.qa.migration;

import android.app.Instrumentation;
import android.content.*;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.*;
import org.json.JSONObject;
import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

// Exercise the platform service from the actual QA APK. A new process runs
// each phase. Inject just the picker result, without opening personal folders.
public final class Probe extends Instrumentation {
    String phase;
    Class<?> mobile;
    Context c;
    @Override public void onCreate(Bundle args){ phase=args.getString("phase");start(); }
    private static void check(boolean ok,String label){if(!ok)throw new AssertionError(label);}
    private JSONObject op(String name)throws Exception{return new JSONObject().put("op",name);}
    private byte[] call(JSONObject command)throws Exception{
        return (byte[])mobile.getMethod("run",Context.class,String.class,byte[].class).invoke(null,c,command.toString(),new byte[0]);
    }
    private byte[] pick(Uri uri,String kind,File dst)throws Exception{
        Class<?> selection=Class.forName("io.feedlearn.Mobile$Selection",true,c.getClassLoader());
        Constructor<?> ctor=selection.getDeclaredConstructor(Uri.class,mobile);
        ctor.setAccessible(true);
        Method transfer=mobile.getDeclaredMethod("transfer",Context.class,JSONObject.class,String.class,selection);
        transfer.setAccessible(true);
        return (byte[])transfer.invoke(null,c,op(kind).put("file",dst.toString()),kind,ctor.newInstance(uri,null));
    }
    private void requireUnavailable(JSONObject cmd)throws Exception{
        try{call(cmd);throw new AssertionError("unexpected read");}
        catch(InvocationTargetException e){
            if(!(e.getCause() instanceof IOException||e.getCause() instanceof SecurityException))throw e;
        }
    }
    private static void verifyPDF(File file)throws Exception{
        try(PdfRenderer pdf=new PdfRenderer(ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY))){
            check(pdf.getPageCount()==1,"PDF");
        }
    }
    @Override public void onStart(){
        Bundle results=new Bundle();
        try {
            c=getTargetContext();
            check(Fixture.QA.equals(c.getPackageName()),"QA only");
            mobile=Class.forName("io.feedlearn.Mobile",true,c.getClassLoader());
            SharedPreferences state=c.getSharedPreferences("migration-fixture",0);
            File file=new File(c.getCacheDir(),"feedlearn-migration-fixture.pdf");
            if("seed".equals(phase)){
                String key="saf:"+(UUID.randomUUID().toString()+UUID.randomUUID()).replace("-","");
                for(int i=0;i<200 && c.checkUriPermission(Fixture.TREE,android.os.Process.myPid(),
                        android.os.Process.myUid(),Intent.FLAG_GRANT_READ_URI_PERMISSION)!=0;i++)Thread.sleep(100);
                JSONObject picked=new JSONObject(new String(pick(Fixture.PDF,"document",file),StandardCharsets.UTF_8));
                verifyPDF(file);
                check(Fixture.NAME.equals(picked.getString("name")),"PDF name");
                check(!picked.getString("token").isEmpty(),"persistable PDF");
                call(op("documentCommit").put("key",key).put("token",picked.getString("token")));
                String root=new String(pick(Fixture.TREE,"folder",file),StandardCharsets.UTF_8);
                check(new File(root,Fixture.NOTE).isFile(),"mirror");
                check(state.edit().putString("key",key).putString("root",root).commit(),"seed");
            }else{
                String key=state.getString("key",null),root=state.getString("root",null);
                check(key!=null&&root!=null,"retained prefs");
                JSONObject read=op("documentRead").put("token",key).put("file",file.toString()).put("limit",1048576);
                JSONObject refresh=op("refresh").put("root",root);
                int status=call(op("documentStatus").put("token",key))[0];
                if("offline".equals(phase)||"revoked".equals(phase)){
                    check(status==("offline".equals(phase)?1:2),"grant status "+status);
                    requireUnavailable(read);requireUnavailable(refresh);
                }else if("moved".equals(phase)){
                    check(status==3,"missing status "+status); requireUnavailable(read);
                }else{
                    check(status==1,"present status "+status);
                    check(call(read)[0]==1,"read");
                    verifyPDF(file);
                    check(root.equals(new String(call(refresh),StandardCharsets.UTF_8)),"folder identity");
                    if("upgrade".equals(phase))check(call(op("stableUpdates"))[0]==0,"QA must not install stable builds");
                }
                File note=new File(root,Fixture.NOTE);
                check(note.length()>0,"preserve previous mirror");
                if("revoked".equals(phase)){
                    call(op("documentCommit").put("key",key));
                    check(c.getSharedPreferences("trees",0).edit().remove(root).commit(),"clear fixture grant");
                    check(state.edit().clear().commit(),"clear state");
                    check(note.delete(),"remove fixture note");
                }
            }
            if(file.exists())check(file.delete(),"clear PDF");
            results.putString("result","PASS "+phase);
            finish(-1,results);
        }catch(Throwable e){
            results.putString("failure",android.util.Log.getStackTraceString(e));
            finish(0,results);
        }
    }
}
