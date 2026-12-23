package io.github.ronnydi.shieldplayer.smb;

import com.hierynomus.msdtyp.AccessMask;
import com.hierynomus.msfscc.FileAttributes;
import com.hierynomus.msfscc.fileinformation.FileIdBothDirectoryInformation;
import com.hierynomus.mserref.NtStatus;
import com.hierynomus.mssmb2.SMB2CreateDisposition;
import com.hierynomus.mssmb2.SMB2ShareAccess;
import com.hierynomus.mssmb2.SMBApiException;
import com.hierynomus.security.bc.BCSecurityProvider;
import com.hierynomus.smbj.SMBClient;
import com.hierynomus.smbj.SmbConfig;
import com.hierynomus.smbj.auth.AuthenticationContext;
import com.hierynomus.smbj.connection.Connection;
import com.hierynomus.smbj.session.Session;
import com.hierynomus.smbj.share.DiskShare;
import com.hierynomus.smbj.share.File;
import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Verbindingen met SMB-shares (smbj, SMB 2/3). Eén DiskShare per
 * geconfigureerde map, hergebruikt tussen scannen en afspelen, en opnieuw
 * opgebouwd als de NAS de verbinding verbrak (slaapstand, herstart).
 *
 * Paden zijn relatief aan de share en gebruiken backslashes: "Muziek\Pop\01.flac".
 */
public final class SmbConnections {

    private static SmbConnections instance;

    public static synchronized SmbConnections get() {
        if (instance == null) instance = new SmbConnections();
        return instance;
    }

    private final SMBClient client;
    private final Map<String, DiskShare> shares = new HashMap<>();

    private SmbConnections() {
        SmbConfig config = SmbConfig.builder()
            .withTimeout(20, TimeUnit.SECONDS)
            .withSoTimeout(30, TimeUnit.SECONDS)
            // Android's eigen crypto mist MD4 (nodig voor NTLM): BouncyCastle gebruiken.
            .withSecurityProvider(new BCSecurityProvider())
            .build();
        client = new SMBClient(config);
    }

    /** Verbonden DiskShare voor deze configuratie (zo nodig opnieuw verbinden). */
    public synchronized DiskShare share(ShareConfig c) throws IOException {
        DiskShare s = shares.get(c.id);
        if (s != null && s.isConnected()) return s;
        shares.remove(c.id);
        String host = c.host.trim();
        int port = 445;
        int colon = host.lastIndexOf(':');
        if (colon > 0 && host.indexOf(':') == colon) { // "nas:4450" (geen IPv6)
            port = Integer.parseInt(host.substring(colon + 1));
            host = host.substring(0, colon);
        }
        Connection conn = client.connect(host, port);
        AuthenticationContext auth = c.username == null || c.username.trim().isEmpty()
            ? AuthenticationContext.guest()
            : new AuthenticationContext(c.username.trim(), (c.password == null ? "" : c.password).toCharArray(), c.domain == null ? "" : c.domain.trim());
        Session session = conn.authenticate(auth);
        s = (DiskShare) session.connectShare(c.share.trim());
        shares.put(c.id, s);
        return s;
    }

    /** Vergeet de verbinding (na wijzigen of verwijderen van een map). */
    public synchronized void forget(String id) {
        DiskShare s = shares.remove(id);
        if (s != null) {
            try {
                s.close();
            } catch (Exception ignored) {
                // al dicht
            }
        }
    }

    /** Een bestand of map in een directorylisting. */
    public static class Entry {

        public final String name;
        public final String path;
        public final boolean directory;
        public final long size;
        public final long modified;

        Entry(String name, String path, boolean directory, long size, long modified) {
            this.name = name;
            this.path = path;
            this.directory = directory;
            this.size = size;
            this.modified = modified;
        }
    }

    public List<Entry> list(ShareConfig c, String dir) throws IOException {
        List<Entry> out = new ArrayList<>();
        for (FileIdBothDirectoryInformation info : share(c).list(dir)) {
            String name = info.getFileName();
            if (name.equals(".") || name.equals("..")) continue;
            long attrs = info.getFileAttributes();
            boolean isDir = (attrs & FileAttributes.FILE_ATTRIBUTE_DIRECTORY.getValue()) != 0;
            boolean hidden = (attrs & FileAttributes.FILE_ATTRIBUTE_HIDDEN.getValue()) != 0;
            if (hidden) continue;
            out.add(new Entry(name, join(dir, name), isDir, info.getEndOfFile(), info.getLastWriteTime().toEpochMillis()));
        }
        return out;
    }

    /** Opent een bestand om te lezen. Zelf sluiten. */
    public File open(ShareConfig c, String path) throws IOException {
        return share(c).openFile(
            path,
            EnumSet.of(AccessMask.GENERIC_READ),
            null,
            SMB2ShareAccess.ALL,
            SMB2CreateDisposition.FILE_OPEN,
            null
        );
    }

    public static String join(String dir, String name) {
        return dir == null || dir.isEmpty() ? name : dir + "\\" + name;
    }

    /**
     * Vertaalt een fout naar een korte code voor de app:
     * host | connect | auth | share | path | denied | other
     */
    public static String errorCode(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof UnknownHostException) return "host";
            if (t instanceof ConnectException || t instanceof SocketTimeoutException) return "connect";
            if (t instanceof SMBApiException) {
                long status = ((SMBApiException) t).getStatusCode();
                if (status == NtStatus.STATUS_LOGON_FAILURE.getValue() || status == NtStatus.STATUS_LOGON_TYPE_NOT_GRANTED.getValue()
                    || status == NtStatus.STATUS_PASSWORD_EXPIRED.getValue() || status == NtStatus.STATUS_ACCOUNT_DISABLED.getValue()) return "auth";
                if (status == NtStatus.STATUS_BAD_NETWORK_NAME.getValue() || status == NtStatus.STATUS_BAD_NETWORK_PATH.getValue()) return "share";
                if (status == NtStatus.STATUS_OBJECT_NAME_NOT_FOUND.getValue() || status == NtStatus.STATUS_OBJECT_PATH_NOT_FOUND.getValue()) return "path";
                if (status == NtStatus.STATUS_ACCESS_DENIED.getValue()) return "denied";
            }
            if (t.getCause() == t) break;
        }
        String msg = String.valueOf(e.getMessage()).toLowerCase();
        if (msg.contains("timeout") || msg.contains("timed out") || msg.contains("connection refused")) return "connect";
        return "other";
    }
}
