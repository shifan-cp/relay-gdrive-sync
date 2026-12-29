package io.github.shifancp.relay;

import java.io.*;
import java.util.*;

public final class TransferTest {
    public static void main(String[] args) throws Exception {
        if (!Transfer.openError(true,503,"renew").contains("Operator") ||
            !Transfer.openError(true,507,"quota").contains("full") ||
            !Transfer.openError(true,401,null).contains("sign in") ||
            Transfer.openError(true,503,"private").contains("private")) throw new AssertionError();
        for(String bad:new String[]{"..",".","a/b","a\\b","con.txt","a.","a ","","a:b","nul"})
            if(Transfer.validName(bad))throw new AssertionError(bad);
        if(!Transfer.validName("Pictures 2026"))throw new AssertionError();
        Transfer.Rate meter=new Transfer.Rate(1000);
        if(meter.update(4096,3000)!=2048 || meter.update(8192,4000)!=4096 ||
            meter.update(0,5000)!=0)throw new AssertionError("Invalid byte rate");
        byte[] data = new byte[1048577];
        new Random(42).nextBytes(data);
        for (long size : new long[]{-1, data.length, 0}) {
            byte[] expected = size == 0 ? new byte[0] : data;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            Transfer.copy(new ByteArrayInputStream(expected),out,size,() -> false,
                count -> { if (count != out.size()) throw new AssertionError(); });
            if (!Arrays.equals(expected,out.toByteArray())) throw new AssertionError();
        }
        ByteArrayOutputStream partial = new ByteArrayOutputStream();
        try {
            Transfer.copy(new ByteArrayInputStream(data),partial,-1,() -> partial.size()>0,n -> {});
            throw new AssertionError();
        } catch (InterruptedIOException expected) {
            if (partial.size() >= data.length) throw new AssertionError();
        }
        try {
            Transfer.copy(new ByteArrayInputStream(data),new ByteArrayOutputStream(),data.length+1,() -> false,n -> {});
            throw new AssertionError();
        } catch (EOFException expected) {}
        System.out.println("Copy, unknown size, empty file, cancellation and truncation checks passed.");
    }
}
