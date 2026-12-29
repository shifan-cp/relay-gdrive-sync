package io.github.shifancp.relay;

import android.content.*;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.database.Cursor;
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
    private final SharedPreferences prefs;
    Relay(Context context) { prefs = context.getSharedPreferences("accounts",0); }
    String get(String key) { return prefs.getString(key,""); }
    void logout() { prefs.edit().clear().apply(); }
    void signOut(){
        String raw;
        try{raw=session("primary");}catch(Exception e){logout();return;}
        logout();
        new Thread(()->{try{profileRequest("logout",raw,null);}catch(Exception ignored){}}).start();
    }
    JSONArray sessions(String target) throws Exception {
        JSONObject data=new JSONObject().put("label","Android · "+get("sender").substring(0,6));
        if(target!=null)data.put("id",target);
        return profileRequest(target==null?"sessions":"revoke-session",session("primary"),data).getJSONArray("sessions");
    }
    private static JSONObject profileRequest(String action,String raw,JSONObject data) throws Exception {
        HttpURLConnection c=connect(HOST+"/auth/"+action,null);
        try{
            c.setRequestMethod("POST");
            c.setRequestProperty("X-Relay-Session",raw);
            c.setRequestProperty("Content-Type","application/json");
            byte[] body=(data==null?"{}":data.toString()).getBytes(UTF_8);
            write(c,body,0,body.length);
            return read(c);
        }finally{c.disconnect();}
    }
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
        if (status==410) throw new Problem("Temporary copy expired after 3 days. Send the file again.");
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
    long transferTotal;
    String inbox="";
    final List<JSONObject> history=new ArrayList<>();
    final List<JSONObject> incoming=new ArrayList<>();
    String registerPhone() throws Exception {
        String id=get("sender");
        if(id.isEmpty()){
            id=UUID.randomUUID().toString();
            prefs.edit().putString("sender",id).commit();
        }
        String label="Android "+id.substring(0,6);
        if(!id.equals(get("registered"))){
            JSONObject props=new JSONObject().put("protocol",PROTOCOL).put("kind","inbox")
                .put("device",id).put("seen",Long.toString(System.currentTimeMillis()));
            notice(grant(session("primary")),label,"",props);
            prefs.edit().putString("registered",id).commit();
        }
        return label;
    }
    private static String notice(String token,String name,String description,JSONObject props) throws Exception {
        return json(API+"files?fields=id",token,new JSONObject().put("name",name).put("description",description)
            .put("parents",new JSONArray().put("appDataFolder")).put("appProperties",props)).getString("id");
    }

    boolean temporaryAvailable;
    Map<String,String> devices() throws Exception {
        String token=grant(session("primary"));
        String query="trashed=false and appProperties has { key='protocol' and value='"+PROTOCOL+"' }";
        Map<String,JSONObject> files=new LinkedHashMap<>();
        Set<String> delivered=new HashSet<>();
        String next="";
        Map<String,String> found=new LinkedHashMap<>();
        do {
            JSONObject page=json(API+"files?spaces=appDataFolder&orderBy=createdTime%20desc&fields=nextPageToken,files(name,createdTime,description,appProperties)&q="+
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
        Set<String> expiredBatches=new HashSet<>();
        Iterator<Map.Entry<String,JSONObject>> cursor=files.entrySet().iterator();
        while(cursor.hasNext()){
            Map.Entry<String,JSONObject> item=cursor.next();
            JSONObject row=item.getValue(),p=row.getJSONObject("appProperties");
            if("yes".equals(p.optString("temporary")) && !delivered.contains(item.getKey()) &&
                row.has("createdTime") && java.time.Instant.parse(row.getString("createdTime")).plusSeconds(72*3600).toEpochMilli()<=System.currentTimeMillis()){
                expiredBatches.add(p.optString("batch"));
                cursor.remove();
            }
        }
        history.clear(); history.addAll(files.values());
        incoming.clear();
        for(Map.Entry<String,JSONObject> entry:files.entrySet()){
            JSONObject p=entry.getValue().getJSONObject("appProperties");
            if(!delivered.contains(entry.getKey()) && !get("sender").isEmpty() && get("sender").equals(p.optString("target")))
                incoming.add(entry.getValue());
        }
        found.remove(get("sender"));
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
        if(!expiredBatches.isEmpty())summary.append(expiredBatches.size()+" expired transfers. Send again if needed.");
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


    private static String mime(String value,String name){
        if(value==null || value.equals("application/octet-stream")){
            int dot=name.lastIndexOf('.');
            if(dot>=0)value=android.webkit.MimeTypeMap.getSingleton()
                .getMimeTypeFromExtension(name.substring(dot+1).toLowerCase(Locale.ROOT));
        }
        return value!=null && value.length()<=100 && value.matches("[a-zA-Z0-9.+_-]+/[a-zA-Z0-9.+_-]+") &&
            !value.toLowerCase(Locale.ROOT).startsWith("application/vnd.google-apps.")?value:"application/octet-stream";
    }
    static long modified(ContentResolver cr,Uri uri){
        if("file".equals(uri.getScheme()))return new File(uri.getPath()).lastModified();
        try(Cursor c=cr.query(uri,new String[]{Document.COLUMN_LAST_MODIFIED},null,null,null)){
            if(c!=null && c.moveToFirst() && !c.isNull(0))return c.getLong(0);
        }catch(RuntimeException ignored){ /* Optional provider metadata. */ }
        return 0;
    }
    static void restoreTime(ContentResolver cr,Uri uri,long ms){
        if(ms<=0 || ms>=253402300800000L)return;
        ContentValues values=new ContentValues();
        values.put(Document.COLUMN_LAST_MODIFIED,ms);
        try{cr.update(uri,values,null,null);}
        catch(RuntimeException ignored){ /* Many document providers expose read-only timestamps. */ }
    }
    private static Uri doc(Uri tree,String id){
        return DocumentsContract.buildDocumentUriUsingTree(tree,id);
    }
    private static final String[] COLUMNS={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE};
    private static final class Entry {
        final Uri uri;
        final String name;
        final long size;
        final boolean directory;
        Entry(Uri tree,Cursor cursor){
            uri=doc(tree,cursor.getString(0));
            name=cursor.getString(1);
            directory=Document.MIME_TYPE_DIR.equals(cursor.getString(2));
            size=cursor.isNull(3)?-1:cursor.getLong(3);
        }
    }
    private static List<Entry> children(ContentResolver cr,Uri parent) throws Exception {
        Uri list=DocumentsContract.buildChildDocumentsUriUsingTree(parent,DocumentsContract.getDocumentId(parent));
        List<Entry> result=new ArrayList<>();
        try(Cursor c=cr.query(list,COLUMNS,null,null,null)){
            if(c==null || c.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING))
                throw new Problem("Folder is unavailable. Wait for it to load and retry.");
            while(c.moveToNext())result.add(new Entry(parent,c));
        }
        return result;
    }
    private static void scan(ContentResolver cr,Uri parent,String prefix,Map<String,Entry> files,
                             Set<Uri> visited,BooleanSupplier stop) throws Exception {
        if(!visited.add(parent)||prefix.length()>3000)throw new Problem("Repeated folder or path too long.");
        for(Entry e:children(cr,parent)){
            check(stop);
            if(!Transfer.validName(e.name))throw new Problem("Rename incompatible file or folder: "+e.name);
            String path=prefix+e.name;
            if(e.directory)scan(cr,e.uri,path+"/",files,visited,stop);
            else {
                if(e.size<=0 || e.size>Transfer.MAX_BYTES)throw new Problem("Empty, unknown size or over " + Transfer.LIMIT_LABEL + ": "+path);
                if(files.put(path,e)!=null)throw new Problem("Duplicate path: "+path);
            }
        }
    }
    private String sendTree(Context ctx,Intent job,BooleanSupplier stop,LongConsumer progress) throws Exception {
        ContentResolver cr=ctx.getContentResolver();
        Uri tree=job.getData();
        Map<String,Entry> files=new LinkedHashMap<>();
        scan(cr,doc(tree,DocumentsContract.getTreeDocumentId(tree)),job.getStringExtra("filename")+"/",files,new HashSet<>(),stop);
        if(files.isEmpty())throw new Problem("No files in this folder.");
        if(job.getBooleanExtra("sync",false)){
            devices();
            String me=get("sender"),peer=job.getStringExtra("targetDevice");
            Map<String,Set<String>> known=new HashMap<>();
            for(JSONObject row:history){
                JSONObject props=row.getJSONObject("appProperties");
                String from=props.optString("sender"),to=props.optString("target");
                if("yes".equals(props.optString("sync")) &&
                   ((me.equals(from)&&peer.equals(to))||(peer.equals(from)&&me.equals(to))))
                    known.computeIfAbsent(row.getString("name"),k->new HashSet<>()).add(props.optString("digest"));
            }
            Iterator<Map.Entry<String,Entry>> it=files.entrySet().iterator();
            while(it.hasNext()){
                Map.Entry<String,Entry> item=it.next();
                Set<String> prior=known.get(item.getKey());
                if(prior!=null && prior.contains(digest(cr,item.getValue().uri,stop)))it.remove();
            }
            if(files.isEmpty())return "No new file versions to send.";
        }
        long total=0,done=0;
        for(Entry e:files.values())total+=e.size;
        if(total>Transfer.MAX_BYTES)throw new Problem("Send up to " + Transfer.LIMIT_LABEL + " at a time. Split this folder into smaller batches.");
        transferTotal=total;
        for(Map.Entry<String,Entry> item:files.entrySet()){
            check(stop);
            Entry e=item.getValue();
            final long offset=done;
            Intent one=new Intent(job).setData(e.uri).putExtra("filename",item.getKey()).putExtra("size",e.size)
                .putExtra("part",UUID.randomUUID().toString()).putExtra("total",files.size());
            sendOne(ctx,one,stop,n->progress.accept(offset+n));
            done+=e.size;
        }
        return files.size()+" files sent. ID "+job.getStringExtra("batch");
    }
    private static String digest(ContentResolver cr,Uri file,BooleanSupplier stop) throws Exception {
        MessageDigest md=MessageDigest.getInstance("SHA-256");
        try(InputStream in=cr.openInputStream(file)){
            byte[] buf=new byte[131072];
            for(int n;(n=in.read(buf))!=-1;){ check(stop);md.update(buf,0,n); }
        }
        return hex(md.digest());
    }
    private JSONObject storage(String session,JSONObject data) throws Exception {
        HttpURLConnection c=connect(HOST+"/auth/storage-open",null);
        try{
            c.setRequestMethod("POST");
            c.setRequestProperty("X-Relay-Session",session);
            c.setRequestProperty("Content-Type","application/json");
            byte[] body=data.toString().getBytes(UTF_8);
            write(c,body,0,body.length);
            return read(c);
        }finally{c.disconnect();}
    }
    void fetchFile(String session,String id,boolean temp,long size,OutputStream out,
                           BooleanSupplier stop,LongConsumer progress) throws Exception {
        String ticket=temp?storage(session,new JSONObject().put("operation","read").put("id",id)).getString("ticket"):null;
        String token=temp?null:grant(session);
        for(long start=0;start<size;start+=CHUNK){
            check(stop);
            long end=Math.min(size,start+CHUNK);
            HttpURLConnection c=connect(temp?HOST+"/auth/storage-chunk":API+"files/"+id+"?alt=media",token);
            try{
                c.setRequestProperty(temp?"X-Relay-Range":"Range","bytes="+start+"-"+(end-1));
                c.setRequestProperty("Accept-Encoding","identity");
                if(temp){
                    c.setRequestMethod("POST");
                    c.setRequestProperty("X-Relay-Session",session);
                    c.setRequestProperty("X-Relay-Ticket",ticket);
                    write(c,new byte[0],0,0);
                }
                if(c.getResponseCode()!=206)throw new Problem("Download unavailable ("+c.getResponseCode()+"). Refresh and retry.");
                final long offset=start;
                try(InputStream in=c.getInputStream()){
                    Transfer.copy(in,out,end-start,stop,n->progress.accept(offset+n));
                }
            }finally{c.disconnect();}
        }
    }
    String receive(Context ctx,Intent job,BooleanSupplier stop,LongConsumer progress) throws Exception {
        if(!get("primaryId").equals(job.getStringExtra("owner")))throw new Problem("Account changed. Refresh and retry.");
        devices();
        String session=session("primary");
        ContentResolver cr=ctx.getContentResolver();
        Uri tree=job.getData(), root=doc(tree,DocumentsContract.getTreeDocumentId(tree));
        int saved=0;
        long downloaded=0;
        transferTotal=0;
        for(JSONObject row:incoming)transferTotal+=row.getJSONObject("appProperties").getLong("bytes");
        for(JSONObject row:incoming){
            check(stop);
            JSONObject p=row.getJSONObject("appProperties");
            String id=p.getString("fileId"),sha=p.getString("digest");
            long size=p.getLong("bytes");
            if(!id.matches("[a-zA-Z0-9_-]+")||!sha.matches("[a-f0-9]{64}")||size<0||size>Transfer.MAX_BYTES)
                throw new Problem("Invalid transfer information.");
            String[] parts=row.getString("name").split("/",-1);
            Uri parent=root;
            boolean verified=false,temp="yes".equals(p.optString("temporary"));
            for(int i=0;i<parts.length;i++){
                String name=parts[i];
                if(!Transfer.validName(name))throw new Problem("Invalid filename in transfer.");
                Entry existing=null;
                for(Entry e:children(cr,parent))if(name.equals(e.name)){existing=e;break;}
                if(i<parts.length-1){
                    if(existing!=null&&!existing.directory)throw new Problem("Folder conflicts with a file: "+name);
                    parent=existing==null?DocumentsContract.createDocument(cr,parent,Document.MIME_TYPE_DIR,name):existing.uri;
                    if(parent==null)throw new Problem("Could not create folder.");
                    continue;
                }
                if(existing!=null && !existing.directory && sha.equals(digest(cr,existing.uri,stop))){verified=true;transferTotal-=size;break;}
                if(existing!=null){
                    int dot=name.lastIndexOf('.');
                    if(dot<1)dot=name.length();
                    name=name.substring(0,dot)+" (Relay "+sha.substring(0,10)+")"+name.substring(dot);
                }
                Uri output=DocumentsContract.createDocument(cr,parent,mime(p.optString("sourceMime",null),name),name);
                if(output==null)throw new Problem("Cannot create file in selected folder.");
                try(OutputStream out=cr.openOutputStream(output,"w")){
                    if(out==null)throw new IOException();
                    final long before=downloaded;
                    fetchFile(session,id,temp,size,out,stop,n->progress.accept(before+n));
                    downloaded+=size;
                }
                verified=sha.equals(digest(cr,output,stop));
                if(verified)restoreTime(cr,output,p.optLong("sourceMtime",0));
            }
            if(!verified)throw new Problem("Download did not verify. The source is still available.");
            check(stop);
            JSONObject receipt=new JSONObject().put("protocol",PROTOCOL).put("kind","receipt").put("parcel",id);
            for(String key:new String[]{"sender","target","digest","part","batch","total","stage","sourceMime","sourceMtime","bytes"})
                if(p.has(key))receipt.put(key,p.getString(key));
            notice(grant(session),row.getString("name"),row.optString("description"),receipt);
            saved++;
        }
        return saved+" files verified and saved.";
    }

    private static final int CHUNK=4*1024*1024;
    private static void check(BooleanSupplier stop) throws InterruptedIOException {
        if (stop.getAsBoolean()) throw new InterruptedIOException();
    }
    private static final class Upload {
        final String session;
        String temporaryBatch, temporaryPart, type;
        long mtime;
        String token;
        long renewed;
        Upload(String session) { this.session=session; }
        void renew() throws Exception {
            token=grant(session);
            renewed=android.os.SystemClock.elapsedRealtime();
        }
        JSONObject send(String name,long size,InputStream in,BooleanSupplier stop,LongConsumer progress) throws Exception {
            boolean temporary=temporaryBatch!=null;
            String url, ticket=null;
            for(int attempt=0;;attempt++){
            check(stop);
            try{
            if(!temporary && token==null)renew();
            if(!temporary && attempt==0 && size>CHUNK) {
                JSONObject quota=null;
                try {
                    quota=json(API+"about?fields=storageQuota(limit,usage)",token,null).optJSONObject("storageQuota");
                } catch(IOException | org.json.JSONException unavailable) {
                    // Drive still enforces its quota.
                }
                if(quota!=null) {
                    long capacity=quota.optLong("limit",-1), used=quota.optLong("usage",-1);
                    if(capacity>=0 && used>=0 && size>capacity-used)
                        throw new Problem("Not enough Drive space. Free up space or choose another account.");
                }
            }
            HttpURLConnection open=temporary ? connect(HOST+"/auth/storage-open",null) :
                connect("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,sha256Checksum",token);
            try {
                open.setRequestMethod("POST");
                open.setRequestProperty("Content-Type","application/json; charset=UTF-8");
                JSONObject info=new JSONObject().put("name",name.substring(name.lastIndexOf('/')+1)).put("mimeType",type);
                if(mtime>0 && mtime<253402300800000L){
                    if(temporary)info.put("mtime",mtime);
                    else info.put("modifiedTime",java.time.Instant.ofEpochMilli(mtime).toString());
                }
                if (temporary) {
                    open.setRequestProperty("X-Relay-Session",session);
                    info.put("operation","write").put("batch",temporaryBatch).put("part",temporaryPart).put("size",size);
                } else {
                    open.setRequestProperty("X-Upload-Content-Type",type);
                    open.setRequestProperty("X-Upload-Content-Length",Long.toString(size));
                    info.put("parents",new JSONArray().put("root"));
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
            break;
            }catch(Problem e){throw e;}
            catch(IOException interrupted){
                if(attempt>=10)throw interrupted;
                for(int tick=0;tick<Math.min(30,1<<attempt);tick++){
                    check(stop);
                    Thread.sleep(1000);
                }
            }
            }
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
                        part.setRequestProperty("Content-Type",type);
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
                        if (++retries>30) throw new Problem("Upload interrupted. Check your connection and send again.");
                        probe=true;
                        for(int wait=0;wait<Math.min(60,1<<Math.min(retries,6));wait++){
                            check(stop);
                            Thread.sleep(1000);
                        }
                    } finally { part.disconnect(); }
                }
                start=end;
            }
            throw new Problem("Drive did not confirm the upload.");
        }
    }

    private static JSONObject uploadFile(Context context, Intent intent, Upload upload, BooleanSupplier stop,
                                         LongConsumer progress) throws Exception {
        ContentResolver cr=context.getContentResolver();
        String type=null;
        try{type=cr.getType(intent.getData());}catch(RuntimeException ignored){}
        upload.type=mime(type,intent.getStringExtra("filename"));
        upload.mtime=modified(cr,intent.getData());
        try(InputStream in=cr.openInputStream(intent.getData())) {
            if (in==null) throw new Problem("Cannot open this file.");
            return upload.send(intent.getStringExtra("filename"),intent.getLongExtra("size",-1),in,stop,progress);
        }
    }
    String send(Context context, Intent intent, BooleanSupplier stop, LongConsumer progress) throws Exception {
        transferTotal=intent.getLongExtra("size",-1);
        if(intent.getBooleanExtra("tree",false))return sendTree(context,intent,stop,progress);
        return sendOne(context,intent,stop,progress);
    }
    private String sendOne(Context context, Intent intent, BooleanSupplier stop, LongConsumer progress) throws Exception {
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
        if (size<=0 || size>Transfer.MAX_BYTES) throw new Problem("Choose a non-empty file up to " + Transfer.LIMIT_LABEL + " with a known size.");
        String sender=get("sender");
        if (sender.isEmpty()) {
            sender=UUID.randomUUID().toString();
            prefs.edit().putString("sender",sender).apply();
        }
        Upload upload=new Upload(secondary?session(role):primary);
        String part=intent.getStringExtra("part");
        if(part==null)part=batch;
        if (temporary) { upload.temporaryBatch=batch; upload.temporaryPart=part; }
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
            .put("batch",batch).put("part",part).put("total",String.valueOf(intent.getIntExtra("total",1))).put("bytes",Long.toString(size))
            .put("digest",file.getString("sha256Checksum"));
        props.put("sourceMime",upload.type);
        if(upload.mtime>0 && upload.mtime<253402300800000L)props.put("sourceMtime",Long.toString(upload.mtime));
        if(temporary) props.put("temporary","yes");
        if(intent.getBooleanExtra("sync",false))props.put("sync","yes");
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
