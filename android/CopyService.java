package io.github.shifancp.relay;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.text.format.Formatter;
import java.io.*;

public final class CopyService extends Service {
    static volatile boolean running;
    static volatile String message = "";
    static volatile int percent = -1;
    private static volatile CopyService current;
    private volatile boolean cancelled;
    private static final String CHANNEL = "copies";
    private static final String PARTIAL = " Check the destination for a partial file.";
    private NotificationManager notifications;
    private long lastReport;
    static void cancel() {
        CopyService service = current;
        if (service != null) service.cancelled = true;
    }
    static String last(Context c) {
        return c.getSharedPreferences("transfer",0).getString("status",
            "You can leave the app while a copy runs.");
    }
    private void remember(String text) {
        getSharedPreferences("transfer",0).edit().putString("status",text).apply();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
    private Notification notice(String text, boolean active) {
        PendingIntent open = PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle(active ? "Relay is copying a file" : "Relay")
            .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(open).setOngoing(active).setAutoCancel(!active).setOnlyAlertOnce(true);
        if (active) {
            PendingIntent stop = PendingIntent.getService(this,1,
                new Intent(this,CopyService.class).setAction("cancel"),PendingIntent.FLAG_IMMUTABLE);
            b.setProgress(100,Math.max(0,percent),percent < 0)
                .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"Cancel",stop).build());
        }
        return b.build();
    }
    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if ("cancel".equals(intent.getAction())) {
            cancel();
            if (!running) stopSelf();
            return START_NOT_STICKY;
        }
        if (running) return START_NOT_STICKY;
        notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL,"File copies",
            NotificationManager.IMPORTANCE_LOW));
        notifications.cancel(2);
        current = this;
        cancelled = false;
        percent = -1;
        message = "Opening files…";
        running = true;
        startForeground(1,notice(message,true));
        remember("Copy interrupted." + PARTIAL);
        new Thread(() -> transfer(intent)).start();
        return START_NOT_STICKY;
    }
    private void transfer(Intent intent) {
        Uri source = intent.getData(), target = intent.getParcelableExtra("target");
        long size = intent.getLongExtra("size",-1);
        boolean sending = intent.hasExtra("targetDevice");
        PowerManager.WakeLock lock = getSystemService(PowerManager.class)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"Relay:Copy");
        String result;
        try {
            lock.acquire(6L * 60 * 60 * 1000);
            boolean receiving=intent.getBooleanExtra("receive",false);
            if(receiving || sending){
                Relay relay=new Relay(this);
                Transfer.Rate speed=new Transfer.Rate(SystemClock.elapsedRealtime());
                java.util.function.LongConsumer report=bytes->{
                    long now=SystemClock.elapsedRealtime();
                    long rate=speed.update(bytes,now);
                    percent=relay.transferTotal>0?(int)Math.min(99,100.0*bytes/relay.transferTotal):-1;
                    if(now-lastReport<400 && bytes<relay.transferTotal)return;
                    message=(receiving?"Downloading":"Uploading")+(percent<0?"":" · "+percent+"%")+
                        (rate>0?" · "+Formatter.formatFileSize(this,rate)+"/s":"");
                    lastReport=now;
                    notifications.notify(1,notice(message,true));
                };
                result=receiving?relay.receive(this,intent,()->cancelled,report):
                    relay.send(this,intent,()->cancelled,report);
                if(speed.rate>0)result+=" · "+Formatter.formatFileSize(this,speed.rate)+"/s";
            } else {
            try (InputStream in = getContentResolver().openInputStream(source);
                 OutputStream out = getContentResolver().openOutputStream(target,"w")) {
                if (in == null || out == null) throw new IOException();
                Transfer.copy(in,out,size,() -> cancelled, bytes -> {
                    long now = SystemClock.elapsedRealtime();
                    if (now - lastReport < 1000 || cancelled) return;
                    lastReport = now;
                    percent = size > 0 ? (int)Math.min(99,100.0 * bytes / size) : -1;
                    message = Formatter.formatFileSize(this,bytes) + " copied" +
                        (percent < 0 ? "" : " · " + percent + "%");
                    notifications.notify(1,notice(message,true));
                });
                message = "Finishing copy…";
            }
            Relay.restoreTime(getContentResolver(),target,Relay.modified(getContentResolver(),source));
            result = "Copy saved. For cloud destinations, check sync in the provider app.";
            }
        } catch (Relay.Problem e) {
            result = e.getMessage();
        } catch (Exception e) {
            result = (cancelled ? "Copy cancelled." : "Copy failed. Check access and free space.") + PARTIAL;
            if (sending) result = cancelled ? "Send cancelled. Check My Drive for a completed copy." :
                "Send failed. Check your connection, sign in again and retry.";
        } finally {
            if (lock.isHeld()) lock.release();
        }
        String summary = result;
        new Handler(Looper.getMainLooper()).post(() -> {
            if (current != this) return;
            remember(summary);
            running = false;
            stopForeground(STOP_FOREGROUND_REMOVE);
            notifications.notify(2,notice(summary,false));
            stopSelf();
        });
    }
    @Override public void onTimeout(int startId, int type) {
        cancelled = true;
        stopSelf();
    }
    @Override public void onDestroy() {
        cancelled = true;
        current = null;
        running = false;
        super.onDestroy();
    }
}
