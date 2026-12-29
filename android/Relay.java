package io.github.shifancp.relay;

import android.content.*;
import android.net.Uri;
import android.security.keystore.*;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.security.*;
import java.util.*;
import java.util.function.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;
import static java.nio.charset.StandardCharsets.UTF_8;

final class Relay {
    static final String HOST = "https://relay-gdrive-sync.olog2n.workers.dev";
    private static final String API = "https://www.googleapis.com/drive/v3/";
    private static final String PROTOCOL = "relay-transfer-1";
    private static final String KEY = "RelayAndroid";
    private static final long MAX = 15L << 30;
    private final SharedPreferences prefs;
    Relay(Context context) { prefs = context.getSharedPreferences("accounts",0); }
    String get(String key) { return prefs.getString(key,""); }
    void logout() { prefs.edit().clear().apply(); }
    static class Problem extends IOException {
        Problem(String message) { super(message); }
    }
    private static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for (byte b : bytes) s.append(String.format(Locale.ROOT,"%02x",b & 255));
        return s.toString();
    }
    private static synchronized SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY)) return (SecretKey)ks.getKey(KEY,null);
        KeyGenerator gen = KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    private static String seal(String role,String value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key());
        cipher.updateAAD(role.getBytes(UTF_8));
        return Base64.encodeToString(cipher.getIV(),2)+"."+Base64.encodeToString(cipher.doFinal(value.getBytes(UTF_8)),2);
    }
    private String session(String role) throws Exception {
        String[] parts = get(role).split("\\.");
        if (parts.length!=2) throw new Problem("Sign in to "+role+" Drive again.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],2)));
        cipher.updateAAD(role.getBytes(UTF_8));
        return new String(cipher.doFinal(Base64.decode(parts[1],2)),UTF_8);
    }
    Uri start(String role) throws Exception {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        String verifier = hex(bytes);
        String challenge = hex(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(UTF_8)));
        prefs.edit().putString("verifier",verifier).putString("pending",role).apply();
        return Uri.parse(HOST+"/auth/android-start?role="+role+"&challenge="+challenge);
    }
    void finish(String ticket) throws Exception {
        String v=get("verifier"), role=get("pending");
        if (v.isEmpty() || ticket==null || ticket.length()>8192) throw new Problem("Start sign-in in Relay first.");
        JSONObject result = post("android-exchange",new JSONObject().put("ticket",ticket).put("verifier",v));
        if (!role.equals(result.getString("role"))) throw new Problem("Try signing in again.");
        String session = result.getString("session");
        String token = grant(session);
        JSONObject user = json(API+"about?fields=user(emailAddress,permissionId)",token,null).getJSONObject("user");
        String email = user.getString("emailAddress"), id=user.getString("permissionId");
        if (role.equals("storage") && (get("primary").isEmpty() || id.equals(get("primaryId"))))
            throw new Problem("Choose a different account for storage.");
        String encrypted=seal(role,session);
        if (!v.equals(get("verifier"))) return;
        SharedPreferences.Editor edit=prefs.edit();
        if (role.equals("primary") && !id.equals(get("primaryId"))) edit.clear();
        edit.remove("verifier").remove("pending").putString(role,encrypted).putString(role+"Id",id)
            .putString(role+"Email",email).apply();
    }
    private static HttpURLConnection connect(String url,String token) throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(20000);
        c.setReadTimeout(90000);
        c.setUseCaches(false);
        if (token!=null) c.setRequestProperty("Authorization","Bearer "+token);
        else c.setRequestProperty("Origin",HOST);
        return c;
    }
    private static void write(HttpURLConnection c,byte[] data,int offset,int length) throws IOException {
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(length);
        try(OutputStream out=c.getOutputStream()) { out.write(data,offset,length); }
    }
    private static JSONObject read(HttpURLConnection c) throws Exception {
        int status=c.getResponseCode();
        if (status==401) throw new Problem("Sign in again to renew Google access.");
        if (status<200 || status>=300) throw new Problem("Request failed ("+status+"). Check Drive permissions and storage.");
        ByteArrayOutputStream data=new ByteArrayOutputStream();
        try(InputStream in=c.getInputStream()) {
            byte[] b=new byte[8192];
            int n;
            while ((n=in.read(b))!=-1) data.write(b,0,n);
        }
        return new JSONObject(data.toString("UTF-8"));
    }
    private static JSONObject json(String url,String token,JSONObject body) throws Exception {
        HttpURLConnection c=connect(url,token);
        try {
            if (body!=null) {
                c.setRequestMethod("POST");
                c.setRequestProperty("Content-Type","application/json; charset=UTF-8");
                byte[] data=body.toString().getBytes(UTF_8);
                write(c,data,0,data.length);
            }
            return read(c);
        } finally { c.disconnect(); }
    }
    private static JSONObject post(String action,JSONObject body) throws Exception {
        return json(HOST+"/auth/"+action,null,body);
    }
    private static String grant(String session) throws Exception {
        return post("android-token",new JSONObject().put("session",session)).getString("token");
    }
    String inbox="";
    boolean temporaryAvailable;
    Map<String,String> devices() throws Exception {
        String token=grant(session("primary"));
        String query="trashed=false and appProperties has { key='protocol' and value='"+PROTOCOL+"' }";
        Map<String,JSONObject> files=new LinkedHashMap<>();
        Set<String> delivered=new HashSet<>();
        String next="";
        Map<String,String> found=new LinkedHashMap<>();
        do {
            JSONObject page=json(API+"files?spaces=appDataFolder&orderBy=createdTime%20desc&fields=nextPageToken,files(name,description,appProperties)&q="+
                Uri.encode(query)+"&pageToken="+Uri.encode(next),token,null);
            JSONArray rows=page.getJSONArray("files");
            for (int i=0;i<rows.length();i++) {
                JSONObject row=rows.getJSONObject(i);
                JSONObject p=row.getJSONObject("appProperties");
                String id=p.optString("device"), kind=p.optString("kind");
                if (kind.equals("inbox") && id.length()>=6) found.put(id,row.getString("name")+" ("+id.substring(0,6)+")");
                if (kind.equals("receipt")) delivered.add(p.optString("parcel"));
                if (kind.equals("mobile") || kind.equals("delivery")) files.put(p.optString("fileId"),row);
            }
            next=page.optString("nextPageToken");
        } while(!next.isEmpty());
        Map<String,String> entries=new LinkedHashMap<>();
        Map<String,Integer> remaining=new HashMap<>();
        for (Map.Entry<String,JSONObject> entry:files.entrySet()) {
            JSONObject row=entry.getValue(), p=row.getJSONObject("appProperties");
            String batch=p.optString("batch"), target=p.optString("target");
            if (batch.isEmpty()) continue;
            entries.put(batch,row.optString("description","").trim().isEmpty()?row.optString("name"):row.optString("description"));
            entries.put(batch,entries.get(batch)+"\nTo "+found.getOrDefault(target,target)+" · ID "+batch);
            if (!delivered.contains(entry.getKey())) remaining.put(batch,remaining.getOrDefault(batch,0)+1);
        }
        StringBuilder summary=new StringBuilder();
        for (boolean waiting:new boolean[]{true,false}) {
            int recent=0;
            for (String batch:entries.keySet()) {
                int n=remaining.getOrDefault(batch,0);
                if (waiting!=(n>0) || (!waiting && recent++>=10)) continue;
                if (summary.length()>0) summary.append("\n\n");
                summary.append(waiting?n+" waiting":"Delivered").append(" · ").append(entries.get(batch));
            }
        }
        inbox=summary.length()==0?"No device transfers yet.":summary.toString();
        try { temporaryAvailable=json(HOST+"/auth/storage-status",null,null).optBoolean("enabled"); }
        catch (Exception ignored) { temporaryAvailable=false; }
        return found;
    }

    private static final int CHUNK=4*1024*1024;
    private static void check(BooleanSupplier stop) throws InterruptedIOException {
        if (stop.getAsBoolean()) throw new InterruptedIOException();
    }
    private static final class Upload {
        final String session;
        String temporaryBatch;
        String token;
        long renewed;
        Upload(String session) throws Exception { this.session=session; renew(); }
        void renew() throws Exception {
            token=grant(session);
            renewed=android.os.SystemClock.elapsedRealtime();
        }
        JSONObject send(String name,long size,InputStream in,BooleanSupplier stop,LongConsumer progress) throws Exception {
            boolean temporary=temporaryBatch!=null;
            HttpURLConnection open=temporary ? connect(HOST+"/auth/storage-open",null) :
                connect("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,sha256Checksum",token);
            String url, ticket=null;
            try {
                open.setRequestMethod("POST");
                open.setRequestProperty("Content-Type","application/json; charset=UTF-8");
                JSONObject info=new JSONObject();
                if (temporary) {
                    open.setRequestProperty("X-Relay-Session",session);
                    info.put("operation","write").put("batch",temporaryBatch).put("part",temporaryBatch).put("size",size);
                } else {
                    open.setRequestProperty("X-Upload-Content-Type","application/octet-stream");
                    open.setRequestProperty("X-Upload-Content-Length",Long.toString(size));
                    info.put("name",name).put("parents",new JSONArray().put("root"));
                }
                byte[] meta=info.toString().getBytes(UTF_8);
                write(open,meta,0,meta.length);
                int status=open.getResponseCode();
                if (status!=200) throw new Problem(Transfer.openError(temporary,status,open.getHeaderField("X-Relay-Stage")));
                if(temporary) {
                    ticket=read(open).getString("ticket");
                    url=HOST+"/auth/storage-chunk";
                } else {
                    url=open.getHeaderField("Location");
                    if (url==null || !url.startsWith("https://www.googleapis.com/upload/drive/"))
                        throw new Problem("Unexpected Drive upload address.");
                }
            } finally { open.disconnect(); }
            MessageDigest hash=MessageDigest.getInstance("SHA-256");
            byte[] buffer=new byte[CHUNK];
            long start=0;
            while (start<size) {
                check(stop);
                int length=(int)Math.min(CHUNK,size-start);
                new DataInputStream(in).readFully(buffer,0,length);
                hash.update(buffer,0,length);
                long end=start+length;
                if (end==size && in.read()!=-1) throw new Problem("Source file changed. Choose it again.");
                long position=start;
                boolean probe=false;
                int retries=0;
                while (position<end) {
                    check(stop);
                    if (!temporary && android.os.SystemClock.elapsedRealtime()-renewed>2700000L) renew();
                    HttpURLConnection part=connect(url,temporary?null:token);
                    try {
                        part.setRequestMethod(temporary?"POST":"PUT");
                        if(temporary) {
                            part.setRequestProperty("X-Relay-Session",session);
                            part.setRequestProperty("X-Relay-Ticket",ticket);
                        }
                        part.setRequestProperty("Content-Type","application/octet-stream");
                        part.setRequestProperty("Content-Range","bytes "+(probe?"*":position+"-"+(end-1))+"/"+size);
                        write(part,buffer,(int)(position-start),probe?0:(int)(end-position));
                        int code=part.getResponseCode();
                        if (code==401) { renewed=-3000000; throw new IOException(); }
                        if (code>=500 || code==429) throw new IOException();
                        if (code==308 || (temporary && "1".equals(part.getHeaderField("X-Relay-Continue")))) {
                            String range=part.getHeaderField("Range");
                            long ack=range==null?0:Long.parseLong(range.substring(range.lastIndexOf('-')+1))+1;
                            if (ack<position || ack>end || ack==size) throw new Problem("Invalid Drive upload offset.");
                            if (ack==position && !probe) throw new IOException();
                            position=ack;
                            probe=false;
                            progress.accept(position);
                            continue;
                        }
                        JSONObject file=read(part);
                        if (end!=size || file.getLong("size")!=size ||
                            !hex(hash.digest()).equals(file.getString("sha256Checksum")))
                            throw new Problem("Drive did not verify the file. No transfer was announced.");
                        return file;
                    } catch (Problem e) { throw e; }
                    catch (IOException e) {
                        if (++retries>5) throw new Problem("Upload interrupted. Check your connection and send again.");
                        probe=true;
                        Thread.sleep(500L << retries);
                    } finally { part.disconnect(); }
                }
                start=end;
            }
            throw new Problem("Drive did not confirm the upload.");
        }
    }

    private static JSONObject uploadFile(Context context, Intent intent, Upload upload, BooleanSupplier stop,
                                         LongConsumer progress) throws Exception {
        try(InputStream in=context.getContentResolver().openInputStream(intent.getData())) {
            if (in==null) throw new Problem("Cannot open this file.");
            return upload.send(intent.getStringExtra("filename"),intent.getLongExtra("size",-1),in,stop,progress);
        }
    }
    String send(Context context, Intent intent, BooleanSupplier stop, LongConsumer progress) throws Exception {
        String name=intent.getStringExtra("filename"), target=intent.getStringExtra("targetDevice");
        long size=intent.getLongExtra("size",-1);
        boolean temporary=intent.getBooleanExtra("temporary",false);
        boolean secondary=!temporary && intent.getBooleanExtra("secondary",false);
        String batch=intent.getStringExtra("batch");
        if (batch==null) batch=UUID.randomUUID().toString();
        String primary=session("primary"), role=secondary?"storage":"primary";
        if (!get("primaryId").equals(intent.getStringExtra("owner")) ||
            !get(role+"Id").equals(intent.getStringExtra("storageId")))
            throw new Problem("The account changed. Choose the receiver again.");
        if (size<=0 || size>MAX) throw new Problem("Choose a non-empty file up to 15 GiB with a known size.");
        String sender=get("sender");
        if (sender.isEmpty()) {
            sender=UUID.randomUUID().toString();
            prefs.edit().putString("sender",sender).apply();
        }
        Upload upload=new Upload(secondary?session(role):primary);
        if (temporary) upload.temporaryBatch=batch;
        JSONObject file=uploadFile(context,intent,upload,stop,progress);
        String id=file.getString("id");
        check(stop);
        boolean usedFallback=false;
        String primaryToken=grant(primary);
        if (secondary) {
            String url=API+"files/"+Uri.encode(id);
            try {
                json(url+"/permissions?sendNotificationEmail=false",upload.token,
                    new JSONObject().put("type","user").put("role","reader").put("emailAddress",get("primaryEmail")));
            } catch (IOException denied) { /* Access may already exist. Verify independently below. */ }
            boolean readable=false;
            for(int attempt=0;attempt<3 && !readable;attempt++) {
                check(stop);
                if(attempt>0) Thread.sleep(attempt*1000L);
                try {
                    JSONObject info=json(url+"?fields=id,size,sha256Checksum,capabilities(canDownload)",primaryToken,null);
                    readable=id.equals(info.optString("id")) && info.optLong("size",-1)==size &&
                        file.getString("sha256Checksum").equals(info.optString("sha256Checksum")) &&
                        info.getJSONObject("capabilities").optBoolean("canDownload");
                } catch (IOException denied) { /* A new permission may take time to propagate. */ }
            }
            if(!readable) {
                if(!intent.getBooleanExtra("fallback",false))
                    throw new Problem("Stored but not sent. Your primary account cannot download this copy. Uncheck Store in and send again.");
                check(stop);
                progress.accept(0);
                JSONObject second=uploadFile(context,intent,new Upload(primary),stop,progress);
                if(!file.getString("sha256Checksum").equals(second.getString("sha256Checksum")))
                    throw new Problem("Source changed between uploads. Review the saved copies and send again.");
                id=second.getString("id");
                primaryToken=grant(primary);
                usedFallback=true;
            }
        }
        String description=intent.getStringExtra("description");
        JSONObject props=new JSONObject().put("protocol",PROTOCOL).put("kind","mobile")
            .put("fileId",id)
            .put("sender",sender).put("phone","Android").put("target",target)
            .put("batch",batch).put("part",batch).put("total","1").put("bytes",Long.toString(size))
            .put("digest",file.getString("sha256Checksum"));
        if(temporary) props.put("temporary","yes");
        check(stop);
        try {
            json(API+"files?fields=id",primaryToken,new JSONObject().put("name",name).put("description",description)
                .put("parents",new JSONArray().put("appDataFolder")).put("appProperties",props)).getString("id");
        } catch (Exception e) {
            throw new Problem("Uploaded, but the PC was not notified. Check your primary sign-in.");
        }
        return (usedFallback ? "Sent using primary storage. Both copies remain." : "Uploaded.") +
            " Open Relay on PC and choose a folder. ID "+batch;
    }
}
