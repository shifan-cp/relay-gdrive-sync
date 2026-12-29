package io.github.shifancp.relay;

import java.io.*;
import java.util.function.*;

final class Transfer {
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
