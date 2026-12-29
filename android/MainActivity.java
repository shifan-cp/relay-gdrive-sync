package io.github.shifancp.relay;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.view.*;
import android.widget.*;

public final class MainActivity extends Activity {
    private static final int OPEN = 1, SAVE = 2;
    private Uri source;
    private boolean tree;
    private Button chooseTree,receive;
    private CheckBox sync;
    private TextView heading;
    private LinearLayout panel;
    private String name;
    private long size;
    private TextView selection, status;
    private Button choose, save, cancel;
    private ProgressBar progress;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private static final int MINT = 0xff87efc6, WHITE = 0xfff1f7fa, GRAY = 0xffb4c8ce;

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private GradientDrawable fill(int color) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(18));
        return shape;
    }
    private void add(LinearLayout parent, View view, int gap) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(gap);
        parent.addView(view, params);
    }
    private TextView label(LinearLayout parent, String value, int font, int color, int gap) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(font);
        view.setTextColor(color);
        view.setLineSpacing(dp(2), 1);
        if (font >= 20 || color == MINT) view.setTypeface(Typeface.DEFAULT_BOLD);
        add(parent, view, gap);
        return view;
    }
    private Button button(LinearLayout parent, String title, boolean primary, View.OnClickListener listener) {
        Button b = new Button(this);
        b.setText(title);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setMinHeight(dp(54));
        b.setTextColor(primary ? 0xff092f30 : WHITE);
        b.setBackground(fill(primary ? MINT : 0xff304650));
        b.setOnClickListener(listener);
        add(parent, b, 14);
        return b;
    }

    private Relay relay;
    private LinearLayout accounts;
    private TextView accountText, inbox;
    private EditText description;
    private boolean wasSending;
    private Button profile, send, signIn, linkDrive, logout, refreshDevices;
    private Spinner devices;
    private CheckBox secondary, temporary;
    private final java.util.List<String> ids = new java.util.ArrayList<>();
    private boolean loading;

    private void profile(String remove) {
        if(loading || CopyService.running)return;
        String account=relay.get("primaryEmail");
        loading=true;
        new Thread(()->{
            try{
                org.json.JSONArray sessions=relay.sessions(remove);
                runOnUiThread(()->{
                    loading=false;
                    if(isFinishing() || isDestroyed() || !account.equals(relay.get("primaryEmail")))return;
                    ScrollView scroll=new ScrollView(this);
                    LinearLayout list=new LinearLayout(this);
                    list.setOrientation(LinearLayout.VERTICAL);
                    list.setPadding(dp(18),dp(10),dp(18),dp(16));
                    scroll.addView(list);
                    label(list,account,16,MINT,8);
                    label(list,"Signed-in sessions",20,WHITE,14);
                    AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Profile").setView(scroll)
                        .setPositiveButton("Done",null).setNeutralButton("Refresh",(d,w)->profile(null)).create();
                    for(int i=0;i<sessions.length();i++){
                        org.json.JSONObject s=sessions.optJSONObject(i);
                        String name=s.optString("label"),id=s.optString("id");
                        boolean current=s.optBoolean("current");
                        label(list,name+(current?" · This session":""),16,WHITE,18);
                        label(list,"Last active "+java.text.DateFormat.getDateTimeInstance().format(new java.util.Date(s.optLong("seen"))),14,GRAY,5);
                        if(!current)button(list,"Remove session",false,v->new AlertDialog.Builder(this)
                            .setMessage("Sign out "+name+"? Relay access ends. Existing Google access can last until it expires.")
                            .setNegativeButton("Cancel",null).setPositiveButton("Remove",(d,w)->{dialog.dismiss();profile(id);}).show());
                    }
                    dialog.show();
                });
            }catch(Exception e){
                runOnUiThread(()->{
                    loading=false;
                    Toast.makeText(this,e instanceof Relay.Problem?e.getMessage():"Refresh your inbox or renew sign-in to see sessions.",Toast.LENGTH_LONG).show();
                });
            }
        }).start();
    }
    private void setupAccounts(LinearLayout root) {
        relay=new Relay(this);
        accounts=new LinearLayout(this);
        accounts.setOrientation(LinearLayout.VERTICAL);
        add(root,accounts,12);
        accountText=label(accounts,"",15,GRAY,0);
        signIn=button(accounts,"Sign in with Google",true,v -> login("primary"));
        profile=button(accounts,"Profile & sessions",false,v->profile(null));
        linkDrive=button(accounts,"Add or change storage Drive",false,v -> login("storage"));
        secondary=new CheckBox(this);
        secondary.setTextColor(WHITE);
        add(accounts,secondary,6);
        temporary=new CheckBox(this);
        temporary.setTextColor(WHITE);
        temporary.setText("Use Relay temporary storage");
        temporary.setOnCheckedChangeListener((button,checked) -> { if (checked) secondary.setChecked(false); });
        secondary.setOnCheckedChangeListener((button,checked) -> { if (checked) temporary.setChecked(false); });
        add(accounts,temporary,6);
        devices=new Spinner(this);
        devices.setMinimumHeight(dp(48));
        add(accounts,devices,8);
        refreshDevices=button(accounts,"Refresh receivers & inbox",false,v -> load(null));
        logout=button(accounts,"Sign out of Relay",false,v -> {
            relay.signOut();
            description.setText("");
            inbox.setText("");
            inbox.setVisibility(View.GONE);
            devices.setAdapter(null);
            ids.clear();
            secondary.setChecked(false);
            temporary.setChecked(false);
            displayAccounts();
        });
        displayAccounts();
    }
    private void displayAccounts() {
        boolean signed=!relay.get("primary").isEmpty();
        int show=signed?View.VISIBLE:View.GONE;
        profile.setVisibility(show);
        devices.setVisibility(show);
        refreshDevices.setVisibility(show);
        linkDrive.setVisibility(show);
        logout.setVisibility(show);
        signIn.setText(signed?"Switch or renew Google login":"Sign in with Google");
        secondary.setVisibility(signed && !relay.get("storage").isEmpty()?View.VISIBLE:View.GONE);
        secondary.setText("Store in "+relay.get("storageEmail"));
        temporary.setVisibility(signed && relay.temporaryAvailable?View.VISIBLE:View.GONE);
        accountText.setText(signed?"Primary · "+relay.get("primaryEmail"):
            "Use the same account as your PC. In Relay on PC, open Profile and save a device name.");
    }
    private void login(String role) {
        try { launch(new Intent(Intent.ACTION_VIEW,relay.start(role)),4); }
        catch (Exception e) { accountText.setText("Could not start sign-in. Try again."); }
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleLogin(intent);
    }
    private void handleLogin(Intent intent) {
        Uri u=intent.getData();
        if (u!=null && "relaytransfer".equals(u.getScheme()) && "login".equals(u.getHost()) &&
            "/complete".equals(u.getPath()) && !CopyService.running && !relay.get("verifier").isEmpty()) {
            load(u.getQueryParameter("ticket"));
        } else if (!relay.get("primary").isEmpty() && !CopyService.running) load(null);
    }
    private void load(String ticket) {
        if (loading || CopyService.running) return;
        loading=true;
        inbox.setText("");
        ids.clear();
        devices.setAdapter(null);
        accountText.setText(ticket==null?"Looking for registered PCs…":"Finishing sign-in…");
        new Thread(() -> {
            try {
                if (ticket!=null) relay.finish(ticket);
                String phone=relay.registerPhone();
                try { relay.sessions(null); } catch(Exception ignored) {}
                java.util.Map<String,String> rows=relay.devices();
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    loading=false;
                    displayAccounts();
                    accountText.append("\nReceive as "+phone+" · "+relay.incoming.size()+" waiting");
                    inbox.setText("Transfer inbox\n\n"+relay.inbox);
                    inbox.setVisibility(View.VISIBLE);
                    java.util.List<String> labels=new java.util.ArrayList<>();
                    labels.add("Choose receiving device");
                    labels.addAll(rows.values());
                    ids.addAll(rows.keySet());
                    devices.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,labels));
                    if (rows.isEmpty()) accountText.append("\nSave a PC name in Relay → Profile, then refresh receivers.");
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    loading=false;
                    displayAccounts();
                    accountText.append("\n"+(e instanceof Relay.Problem?e.getMessage():"Connection failed. Check your network and sign in again."));
                });
            }
        }).start();
    }
    private void confirmSend() {
        int index=devices.getSelectedItemPosition()-1;
        if (loading || index<0 || index>=ids.size()) {
            Toast.makeText(this,"Choose a receiving device first.",Toast.LENGTH_LONG).show();
            return;
        }
        if (size<=0 || size>Transfer.MAX_BYTES || name.matches(".*[<>:\"/\\\\|?*\\x00-\\x1f].*") ||
            name.endsWith(".") || name.endsWith(" ") ||
            name.matches("(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\..*)?$")) {
            Toast.makeText(this,"Choose a non-empty file up to " + Transfer.LIMIT_LABEL + " with a known size and a Windows-compatible name.",Toast.LENGTH_LONG).show();
            return;
        }
        boolean temp=temporary.isChecked() && relay.temporaryAvailable;
        boolean other=!temp && secondary.isChecked() && !relay.get("storage").isEmpty();
        String role=other?"storage":"primary";
        Intent job=new Intent(this,CopyService.class).setData(source)
            .putExtra("temporary",temp).putExtra("tree",tree).putExtra("sync",tree && sync.isChecked())
            .putExtra("description",description.getText().toString().trim())
            .putExtra("batch",java.util.UUID.randomUUID().toString())
            .putExtra("filename",name).putExtra("size",size).putExtra("targetDevice",ids.get(index))
            .putExtra("secondary",other).putExtra("storageId",relay.get(role+"Id")).putExtra("owner",relay.get("primaryId"));
        CheckBox fallback=new CheckBox(this);
        fallback.setText("If sharing fails, also upload a copy to "+relay.get("primaryEmail")+". This uses both accounts’ storage.");
        AlertDialog.Builder dialogBuilder=new AlertDialog.Builder(this);
        if (other) dialogBuilder.setView(fallback);
        dialogBuilder.setTitle("Send to "+devices.getSelectedItem()+"?")
            .setMessage(name+"\n\n"+(temp?"Relay temporary storage is managed by the operator, who can see original filenames, metadata and contents. Keep your original. Temporary copies move to Drive trash after 3 days, even if downloaded.":
                "A copy stays in My Drive of "+relay.get(role+"Email")+"."+
                (other?" Relay will give "+relay.get("primaryEmail")+" read access to this file only. Sign in on the PC with that primary account.":"")))
            .setNegativeButton("Cancel",null).setPositiveButton("Upload & send",(dialog,which) -> {
                startForegroundService(job.putExtra("fallback",other && fallback.isChecked()));
                description.setText("");
                wasSending=true;
                source=null;
            }).show();
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            source = state.getParcelable("source");
            name = state.getString("name");
            size = state.getLong("size"); tree=state.getBoolean("tree");
        }
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xff10191f);
        scroll.setOnApplyWindowInsetsListener((v,i) -> {
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(),
                i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
            return i;
        });
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(22),dp(24),dp(22),dp(36));
        scroll.addView(root);
        TextView brand = label(root,"  Relay",24,WHITE,0);
        android.graphics.drawable.Drawable icon = getDrawable(getApplicationInfo().icon);
        icon.setBounds(0,0,dp(42),dp(42));
        brand.setCompoundDrawables(icon,null,null,null);
        brand.setGravity(Gravity.CENTER_VERTICAL);
        heading=label(root,"Your devices",30,WHITE,18);
        setupAccounts(root);
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(18),dp(18),dp(18),dp(18));
        panel.setBackground(fill(0xff1c2b33));
        add(root,panel,20);
        label(panel,"SEND & RECEIVE",12,MINT,0);
        receive=button(panel,"Receive from PC · choose folder",false,v -> launch(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE),12));
        chooseTree=button(panel,"Choose whole folder",false,v -> launch(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE),11));
        selection = label(panel,"",17,WHITE,10);
        selection.setMaxLines(3);
        selection.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        progress = new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        add(panel,progress,16);
        status = label(panel,"",15,GRAY,10);
        choose = button(panel,"Choose file",false,v -> {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    != PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},10);
            else pick();
        });
        sync=new CheckBox(this);
        sync.setTextColor(WHITE);
        sync.setText("Sync changes only · keep both versions, no deletions");
        add(panel,sync,6);
        description=new EditText(this);
        description.setHint("Transfer description (optional)");
        description.setTextColor(WHITE);
        description.setHintTextColor(GRAY);
        description.setMaxLines(4);
        description.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(240)});
        if (state!=null) description.setText(state.getString("description",""));
        add(panel,description,8);
        send = button(panel,"Send to device",true,v -> confirmSend());
        save = button(panel,"Copy only · choose folder",false,v -> {
            String type = getContentResolver().getType(source);
            launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type == null ? "application/octet-stream" : type)
                .putExtra(Intent.EXTRA_TITLE,name), SAVE);
        });
        cancel = button(panel,"Cancel copy",false,v -> CopyService.cancel());
        inbox=label(root,"",16,WHITE,20);
        inbox.setTextIsSelectable(true);
        inbox.setVisibility(View.GONE);
        label(root,"Connect a computer",21,WHITE,28);
        label(root,"Open Relay in Chrome or Edge on your PC with the primary account. Choose a download folder when prompted. Copy only saves a regular file without notifying a device.",15,GRAY,6);
        button(root,"Open Relay in browser  ↗",false,v -> launch(new Intent(Intent.ACTION_VIEW,
            Uri.parse("https://relay-gdrive-sync.olog2n.workers.dev/")),3));
        setContentView(scroll);
        handleLogin(getIntent());
    }
    private void launch(Intent intent, int code) {
        try { startActivityForResult(intent,code); }
        catch (ActivityNotFoundException e) { Toast.makeText(this,"No compatible app installed.",Toast.LENGTH_LONG).show(); }
    }
    private void pick() {
        launch(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), OPEN);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        if (code == 10) pick();
    }
    @Override public void onSaveInstanceState(Bundle state) {
        state.putParcelable("source",source); state.putBoolean("tree",tree);
        state.putString("name",name);
        state.putLong("size",size);
        state.putString("description",description.getText().toString());
        super.onSaveInstanceState(state);
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (result != RESULT_OK || data == null || data.getData() == null || CopyService.running) return;
        Uri uri = data.getData();
        if (!"content".equals(uri.getScheme())) return;
        if(request==12){
            startForegroundService(new Intent(this,CopyService.class).setData(uri)
                .putExtra("owner",relay.get("primaryId")).putExtra("receive",true));
            source=null;
            wasSending=true;
        } else if(request==11){
            Uri root=android.provider.DocumentsContract.buildDocumentUriUsingTree(uri,
                android.provider.DocumentsContract.getTreeDocumentId(uri));
            try(Cursor c=getContentResolver().query(root,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
                if(c!=null && c.moveToFirst()){
                    name=c.getString(0);source=uri;tree=true;size=100;
                }
            }catch(RuntimeException e){Toast.makeText(this,"Folder unavailable",Toast.LENGTH_LONG).show();}
        } else if (request == OPEN) {
            tree=false;
            source = uri;
            name = "Relay file";
            size = -1;
            try (Cursor c = getContentResolver().query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)) {
                if (c != null && c.moveToFirst()) {
                    if (!c.isNull(0)) name = c.getString(0);
                    if (!c.isNull(1)) size = c.getLong(1);
                }
            } catch (RuntimeException ignored) { /* Some cloud providers omit metadata. */ }
        } else if (request == SAVE && source != null && !source.equals(uri)) {
            startForegroundService(new Intent(this,CopyService.class).setData(source)
                .putExtra("target",uri).putExtra("size",size));
            source = null;
        }
    }
    private final Runnable refresh = new Runnable() {
        public void run() {
            boolean busy = CopyService.running;
            if (busy) wasSending=true;
            if (!busy && wasSending && !loading) {
                wasSending=false;
                if (!relay.get("primary").isEmpty()) load(null);
            }
            selection.setText(busy ? "Transfer in progress" : source == null ? "No file selected" : name);
            boolean signed=!relay.get("primary").isEmpty();
            heading.setText(signed?"Your devices":"Welcome to Relay");
            panel.setVisibility(signed||busy?View.VISIBLE:View.GONE);
            receive.setVisibility(busy?View.GONE:View.VISIBLE);
            receive.setEnabled(!loading);
            chooseTree.setVisibility(busy?View.GONE:View.VISIBLE);
            accounts.setVisibility(busy ? View.GONE : View.VISIBLE);
            for (Button b : new Button[]{signIn,linkDrive,refreshDevices,logout,profile}) b.setEnabled(!loading);
            send.setVisibility(!busy && source!=null && !relay.get("primary").isEmpty()?View.VISIBLE:View.GONE);
            send.setEnabled(!loading);
            description.setVisibility(send.getVisibility());
            sync.setVisibility(tree?send.getVisibility():View.GONE);
            status.setText(busy ? CopyService.message : source == null ?
                CopyService.last(MainActivity.this) : "Choose a receiver above, then send.");
            choose.setVisibility(busy ? View.GONE : View.VISIBLE);
            save.setVisibility(!tree && !busy && source != null ? View.VISIBLE : View.GONE);
            cancel.setVisibility(busy ? View.VISIBLE : View.GONE);
            progress.setVisibility(busy ? View.VISIBLE : View.GONE);
            progress.setIndeterminate(CopyService.percent < 0);
            progress.setProgress(CopyService.percent);
            handler.postDelayed(this,400);
        }
    };
    @Override protected void onResume() { super.onResume(); refresh.run(); }
    @Override protected void onPause() { handler.removeCallbacks(refresh); super.onPause(); }
}
