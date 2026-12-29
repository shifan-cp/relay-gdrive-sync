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
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            source = state.getParcelable("source");
            name = state.getString("name");
            size = state.getLong("size");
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
        label(root,"Copy a file",32,WHITE,28);
        label(root,"Choose Drive as the destination to upload, or pick a file from Drive to download.",16,GRAY,6);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(18),dp(18),dp(18),dp(18));
        panel.setBackground(fill(0xff1c2b33));
        add(root,panel,20);
        label(panel,"BACKGROUND COPY",12,MINT,0);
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
        save = button(panel,"Choose destination & copy",true,v -> {
            String type = getContentResolver().getType(source);
            launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type == null ? "application/octet-stream" : type)
                .putExtra(Intent.EXTRA_TITLE,name), SAVE);
        });
        cancel = button(panel,"Cancel copy",false,v -> CopyService.cancel());
        label(root,"Device transfers",21,WHITE,28);
        label(root,"Open Relay in your browser to sign in, send to another device or manage folder pairs. Keep that tab open during web transfers.",15,GRAY,6);
        button(root,"Open Relay in browser  ↗",false,v -> launch(new Intent(Intent.ACTION_VIEW,
            Uri.parse("https://relay-gdrive-sync.olog2n.workers.dev/")),3));
        setContentView(scroll);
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
        state.putParcelable("source",source);
        state.putString("name",name);
        state.putLong("size",size);
        super.onSaveInstanceState(state);
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (result != RESULT_OK || data == null || data.getData() == null || CopyService.running) return;
        Uri uri = data.getData();
        if (!"content".equals(uri.getScheme())) return;
        if (request == OPEN) {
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
            selection.setText(busy ? "Copy in progress" : source == null ? "No file selected" : name);
            status.setText(busy ? CopyService.message : source == null ?
                CopyService.last(MainActivity.this) : "In the next window, choose a folder and tap Save.");
            choose.setVisibility(busy ? View.GONE : View.VISIBLE);
            save.setVisibility(!busy && source != null ? View.VISIBLE : View.GONE);
            cancel.setVisibility(busy ? View.VISIBLE : View.GONE);
            progress.setVisibility(busy ? View.VISIBLE : View.GONE);
            progress.setIndeterminate(CopyService.percent < 0);
            progress.setProgress(CopyService.percent);
            handler.postDelayed(this,600);
        }
    };
    @Override protected void onResume() { super.onResume(); refresh.run(); }
    @Override protected void onPause() { handler.removeCallbacks(refresh); super.onPause(); }
}
