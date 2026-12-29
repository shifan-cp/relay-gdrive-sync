package io.github.shifancp.relay;

import java.io.*;
import java.util.function.*;

final class Transfer {
    static final int LIMIT_GIB = 100;
    static final long MAX_BYTES = (long)LIMIT_GIB << 30;
    static final String LIMIT_LABEL = LIMIT_GIB + " GiB";
    static final class Rate {
        long start,base,last,rate;
        Rate(long now){start=now;}
        long update(long bytes,long now){
            if(bytes<last){base=bytes;start=now;rate=0;}
            last=bytes;
            long elapsed=now-start;
            if(bytes>base && elapsed>0){
                rate=(bytes-base)*1000/elapsed;
                if(elapsed>=1500){start=now;base=bytes;}
            }
            return rate;
        }
    }
    static boolean validName(String s) {
        return s!=null && !s.isEmpty() && s.length()<=255 && !s.endsWith(".") && !s.endsWith(" ") &&
            !s.matches("(?s).*[<>:\"/\\\\|?*\\x00-\\x1f].*") &&
            !s.matches("(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\..*)?$");
    }
    static String openError(boolean temporary,int status,String stage) {
        String prefix=(temporary?"Relay storage":"Google Drive")+" ("+status+"). ";
        if (temporary) {
            if ("renew".equals(stage)) return prefix+"Operator must check the storage connection.";
            if ("list".equals(stage)) return prefix+"Cannot list temporary files.";
            if ("folder".equals(stage)) return prefix+"Cannot create the temporary folder.";
            if ("create".equals(stage)) return prefix+"Drive rejected upload creation.";
            if ("location".equals(stage)) return prefix+"Unexpected upload address.";
            if ("quota".equals(stage)) return prefix+"Temporary Drive is full. Use your own Drive.";
            if (status==413) return prefix+"Temporary storage limit reached. Use your own Drive.";
            if (status==400) return prefix+"Check the file size and select it again.";
        }
        if (status==401 || status==403) return prefix+"Access denied. Check the selected account and sign in again.";
        if (status==429) return prefix+"Too many requests. Retry later.";
        return prefix+"Upload could not start. Retry later.";
    }
    static void copy(InputStream in, OutputStream out, long size, BooleanSupplier stop,
                     LongConsumer progress) throws IOException {
        byte[] buffer = new byte[262144];
        long total = 0;
        for (;;) {
            if (stop.getAsBoolean()) throw new InterruptedIOException();
            int count = in.read(buffer);
            if (count == -1) break;
            if (stop.getAsBoolean()) throw new InterruptedIOException();
            out.write(buffer,0,count);
            total += count;
            progress.accept(total);
        }
        if (size >= 0 && total != size) throw new EOFException();
        out.flush();
    }
}
