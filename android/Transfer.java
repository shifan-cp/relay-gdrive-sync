package io.github.shifancp.relay;

import java.io.*;
import java.util.function.*;

final class Transfer {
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
