package io.github.shifancp.relay;

import android.app.Instrumentation;
import android.content.*;
import android.net.Uri;
import android.os.Bundle;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.*;
import org.json.*;
import static java.nio.charset.StandardCharsets.UTF_8;

// Compiled only into the temporary CI instrumentation APK.
public class DeviceTest extends Instrumentation {
    private static final byte[] data=new byte[4194304+31];
    private static boolean shared, retried, restricted;
    private static String receipt;
    private static String uploaded;
    private static boolean fallbackUsed;
    private static int offset;
    static void require(boolean ok) {
        if (!ok) throw new AssertionError("Unexpected Drive operation");
    }
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    @Override public void onStart() {
        Bundle result=new Bundle();
        try {
            Context c=getTargetContext();
            Relay relay=new Relay(c);
            relay.logout();
            for(String role:new String[]{"primary","storage"}) {
                Uri login=relay.start(role);
                require(login.getQueryParameter("challenge").length()==64);
                relay.finish(role);
                require(relay.get(role+"Id").equals(role));
            }
            require(relay.devices().containsKey("desktop"));
            require(relay.temporaryAvailable);
            new Random(872).nextBytes(data);
            File file=new File(c.getCacheDir(),"report.bin");
            try(FileOutputStream out=new FileOutputStream(file)) { out.write(data); }
            Intent job=new Intent(c,CopyService.class).setData(Uri.fromFile(file))
                .putExtra("description","Weekend notes").putExtra("batch","test-transfer")
                .putExtra("size",(long)data.length).putExtra("filename","report.bin")
                .putExtra("owner","primary").putExtra("targetDevice","desktop")
                .putExtra("secondary",true).putExtra("storageId","storage");
            for(int mode=0;mode<3;mode++) {
                restricted=mode!=0;
                fallbackUsed=false;
                retried=shared=false;
                offset=0;
                receipt=null;
                try {
                    relay.send(c,job.putExtra("fallback",mode==2),()->false,n -> require(n<=data.length));
                } catch(Relay.Problem e) {
                    require(mode==1 && receipt==null && !fallbackUsed && e.getMessage().contains("Stored but not sent"));
                    continue;
                }
                require(mode!=1 && fallbackUsed==(mode==2));
                require(shared && retried && offset==data.length);
                JSONObject info=new JSONObject(receipt);
                require(info.getJSONArray("parents").getString(0).equals("appDataFolder"));
                JSONObject p=info.getJSONObject("appProperties");
                require(p.getString("fileId").equals(mode==2?"fallback":"remote") && p.getString("target").equals("desktop"));
                require(!p.has("needsDrive") && !p.has("storage"));
                require(p.getString("batch").equals("test-transfer") && info.getString("description").equals("Weekend notes"));
                relay.devices();
                require(relay.inbox.contains("Weekend notes") && relay.inbox.contains("ID test-transfer") && relay.inbox.contains("1 waiting"));
            }
            shared=false;
            fallbackUsed=false;
            retried=false;
            job.putExtra("temporary",true).putExtra("storageId","primary")
                .putExtra("batch",UUID.randomUUID().toString());
            relay.send(c,job,()->false,n -> require(n<=data.length));
            require(!shared && retried && offset==data.length);
            JSONObject notice=new JSONObject(receipt);
            require(notice.getString("description").equals("Weekend notes"));
            require(notice.getJSONObject("appProperties").getString("temporary").equals("yes"));
            require(notice.getJSONObject("appProperties").getLong("sourceMtime")==file.lastModified());
            ByteArrayOutputStream received=new ByteArrayOutputStream();
            relay.fetchFile("primary","remote",true,data.length,received,()->false,n->require(n<=data.length));
            require(Arrays.equals(received.toByteArray(),data));
            relay.logout();
            result.putString("result","RELAY_TRANSFER_PASSED");
            finish(-1,result);
        } catch(Throwable failure) {
            android.util.Log.e("RelayTest","Android test failed",failure);
            result.putString("result",failure.toString());
            finish(0,result);
        }
    }
    static final class Mock extends HttpURLConnection {
        final ByteArrayOutputStream body=new ByteArrayOutputStream();
        String response;
        byte[] download;
        Mock(URL url){super(url);}
        public void disconnect(){}
        public boolean usingProxy(){return false;}
        public void connect(){}
        public OutputStream getOutputStream(){return body;}
        public String getHeaderField(String key){
            if(key.equals("X-Relay-Continue") && body.size()==0)return "1";
            if(key.equals("Location"))return "https://www.googleapis.com/upload/drive/v3/files?upload_id=test";
            if(key.equals("Range") && offset>0)return "bytes=0-"+(offset-1);
            return null;
        }
        public InputStream getInputStream(){return new ByteArrayInputStream(download==null?response.getBytes(UTF_8):download);}
        public int getResponseCode() throws IOException {
            // Reading status and then parsing the body uses the same HTTP response.
            if (response!=null) return 200;
            try {
                String path=url.getPath(), auth=getRequestProperty("Authorization");
                String role="Bearer primary".equals(auth)?"primary":"storage";
                if(path.endsWith("android-exchange")) {
                    String ticket=new JSONObject(body.toString("UTF-8")).getString("ticket");
                    response=new JSONObject().put("role",ticket).put("session",ticket).toString();
                } else if(path.endsWith("android-token")) {
                    response=new JSONObject().put("token",new JSONObject(body.toString("UTF-8")).getString("session")).toString();
                } else if(path.endsWith("/about")) {
                    response=new JSONObject().put("user",new JSONObject().put("emailAddress",role+"@example.test").put("permissionId",role)).toString();
                } else if(path.endsWith("storage-status")) {
                    response="{\"enabled\":true}";
                } else if(path.endsWith("storage-open")) {
                    require(getRequestProperty("X-Relay-Session").equals("primary"));
                    require(!body.toString("UTF-8").contains("Weekend notes"));
                    JSONObject details=new JSONObject(body.toString("UTF-8"));
                    if("write".equals(details.optString("operation"))){
                        require("report.bin".equals(details.getString("name")));
                        require(details.has("mimeType"));
                    }
                    offset=0;
                    response="{\"ticket\":\"test-ticket\"}";
                } else if(path.startsWith("/upload/") || path.endsWith("storage-chunk")) {
                    boolean temporary=path.endsWith("storage-chunk");
                    if (!temporary && getRequestMethod().equals("POST")) {
                        if ("Bearer primary".equals(auth)) {
                            require(restricted && shared);
                            fallbackUsed=true;
                        }
                        offset=0;
                        return 200;
                    }
                    if(temporary)require(auth==null && "test-ticket".equals(getRequestProperty("X-Relay-Ticket")));
                    else require((fallbackUsed?"Bearer primary":"Bearer storage").equals(auth));
                    String range=getRequestProperty("X-Relay-Range");
                    if(temporary && range!=null){
                        require("primary".equals(getRequestProperty("X-Relay-Session")));
                        String[] bounds=range.substring(6).split("-");
                        download=Arrays.copyOfRange(data,Integer.parseInt(bounds[0]),Integer.parseInt(bounds[1])+1);
                        return 206;
                    }
                    if(body.size()==0) { retried=true; return temporary?200:308; }
                    byte[] chunk=body.toByteArray();
                    for(int i=0;i<chunk.length;i++)require(chunk[i]==data[offset+i]);
                    offset+=chunk.length;
                    if(offset<data.length)return 503;
                    StringBuilder digest=new StringBuilder();
                    for(byte b:MessageDigest.getInstance("SHA-256").digest(data))digest.append(String.format(Locale.US,"%02x",b&255));
                    response=new JSONObject().put("id",fallbackUsed?"fallback":"remote").put("size",data.length).put("sha256Checksum",digest.toString()).toString();
                    uploaded=response;
                } else if(path.endsWith("/files/remote")) {
                    require("Bearer primary".equals(auth) && shared);
                    if(restricted)return 403;
                    response=new JSONObject(uploaded).put("capabilities",new JSONObject().put("canDownload",true)).toString();
                } else if(path.endsWith("/permissions")) {
                    require("Bearer storage".equals(auth));
                    JSONObject grant=new JSONObject(body.toString("UTF-8"));
                    require(grant.getString("emailAddress").equals("primary@example.test") && grant.getString("role").equals("reader"));
                    shared=true;
                    if(restricted)return 403;
                    response="{}";
                } else {
                    require("Bearer primary".equals(auth));
                    if(getRequestMethod().equals("GET")) {
                        JSONArray rows=new JSONArray().put(new JSONObject().put("name","PC")
                            .put("appProperties",new JSONObject().put("kind","inbox").put("device","desktop")));
                        if(receipt!=null) rows.put(new JSONObject(receipt));
                        response=new JSONObject().put("files",rows).toString();
                    }
                    else {
                        receipt=body.toString("UTF-8");
                        response="{\"id\":\"notice\"}";
                    }
                }
                return 200;
            } catch(Exception e){throw new AssertionError(e);}
        }
    }
}
