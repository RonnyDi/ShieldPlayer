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
import com.hierynomus.smbj.session.SMB2GuestSigningRequiredException;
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

    // Elke map een eigen client en dus een eigen verbinding: een gast- en een
    // gebruikerssessie op dezelfde verbinding (SMB 3.1.1) zitten elkaar in de weg.
    private final Map<String, SMBClient> clients = new HashMap<>();
    private final Map<String, DiskShare> shares = new HashMap<>();

    /** Per client een eigen config, en dus een eigen client-GUID voor de server. */
    private static SmbConfig newConfig() {
        return SmbConfig.builder()
            // Wachttijd per verzoek aan de server. Bewust geen socket-timeout
            // (withSoTimeout): smbj verbreekt dan de hele verbinding zodra die
            // even stil ligt, en dat gebeurt tijdens het afspelen steeds als
            // de speler genoeg vooruit heeft geladen. Nummers stopten daardoor
            // na een paar minuten.
            .withTimeout(20, TimeUnit.SECONDS)
            // Android's eigen crypto mist MD4 (nodig voor NTLM): BouncyCastle gebruiken.
            .withSecurityProvider(new BCSecurityProvider())
            // SMB3-versleuteling aanbieden: servers die ze verplichten
            // ("smb encrypt = required") weigeren anders elke aanmelding.
            .withEncryptData(true)
            // Korte verbindingstijd: een server die uit staat snel melden.
            .withSocketFactory(new QuickConnectSocketFactory())
            .build();
    }

    /** Verbonden DiskShare voor deze configuratie (zo nodig opnieuw verbinden). */
    public synchronized DiskShare share(ShareConfig c) throws IOException {
        DiskShare s = shares.get(c.id);
        if (s != null && s.isConnected() && connectionOf(s) != null && connectionOf(s).isConnected()) return s;
        if (s != null) forget(c.id);
        String host = c.host.trim();
        int port = 445;
        int colon = host.lastIndexOf(':');
        if (colon > 0 && host.indexOf(':') == colon) { // "nas:4450" (geen IPv6)
            port = Integer.parseInt(host.substring(colon + 1));
            host = host.substring(0, colon);
        }
        SMBClient client = clients.get(c.id);
        if (client == null) {
            client = new SMBClient(newConfig());
            clients.put(c.id, client);
        }
        Connection conn = client.connect(host, port);
        try {
            AuthenticationContext auth = c.isGuest()
                ? AuthenticationContext.guest()
                : credentials(c);
            Session session = conn.authenticate(auth);
            s = (DiskShare) session.connectShare(c.share.trim());
        } catch (RuntimeException e) {
            // Een verbinding met een mislukte aanmelding is onbruikbaar (en
            // smbj zou ze bij de volgende poging hergebruiken): weggooien.
            closeQuietly(conn);
            throw e;
        }
        shares.put(c.id, s);
        return s;
    }

    /** Gebruikersnaam mag ook "PC\\naam" of "DOMEIN\\naam" zijn. */
    static AuthenticationContext credentials(ShareConfig c) {
        String user = c.username.trim();
        String domain = c.domain == null ? "" : c.domain.trim();
        int slash = user.indexOf('\\');
        if (slash > 0 && domain.isEmpty()) {
            domain = user.substring(0, slash);
            user = user.substring(slash + 1);
        }
        return new AuthenticationContext(user, (c.password == null ? "" : c.password).toCharArray(), domain);
    }

    private static Connection connectionOf(DiskShare s) {
        try {
            return s.getTreeConnect().getSession().getConnection();
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static void closeQuietly(Connection conn) {
        try {
            conn.close(true);
        } catch (Exception ignored) {
            // al dicht
        }
    }

    /** Fouten waarbij de verbinding zelf stuk is (en niet de vraag). */
    private static boolean isTransportError(Throwable e) {
        return !(e instanceof SMBApiException) && !(e instanceof SMB2GuestSigningRequiredException);
    }

    /**
     * Vergeet de verbinding (na wijzigen of verwijderen van een map, of als ze
     * stuk is). Ook de verbinding zelf gaat dicht: smbj hield die anders vast,
     * ook als de server ze al verbrak, en elke nieuwe poging liep dan vast op
     * "Connection reset" of "Broken pipe".
     */
    public synchronized void forget(String id) {
        DiskShare s = shares.remove(id);
        if (s != null) {
            Connection conn = connectionOf(s);
            try {
                s.close();
            } catch (Exception ignored) {
                // al dicht
            }
            if (conn != null) closeQuietly(conn);
        }
        SMBClient client = clients.remove(id);
        if (client != null) client.close();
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
        List<FileIdBothDirectoryInformation> infos;
        boolean reused = hasConnection(c.id);
        try {
            infos = share(c).list(dir);
        } catch (IOException | RuntimeException e) {
            if (!reused || !isTransportError(e)) throw e;
            forget(c.id); // verbinding was stuk: één keer opnieuw
            infos = share(c).list(dir);
        }
        List<Entry> out = new ArrayList<>();
        for (FileIdBothDirectoryInformation info : infos) {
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
        boolean reused = hasConnection(c.id);
        try {
            return openOnce(c, path);
        } catch (IOException | RuntimeException e) {
            if (!reused || !isTransportError(e)) throw e;
            forget(c.id);
            return openOnce(c, path);
        }
    }

    private File openOnce(ShareConfig c, String path) throws IOException {
        return share(c).openFile(
            path,
            EnumSet.of(AccessMask.GENERIC_READ),
            null,
            SMB2ShareAccess.ALL,
            SMB2CreateDisposition.FILE_OPEN,
            null
        );
    }

    private synchronized boolean hasConnection(String id) {
        return shares.containsKey(id);
    }

    /** Kan de server niet bereikt worden (in tegenstelling tot bv. een fout wachtwoord)? */
    public static boolean isUnreachable(Throwable e) {
        String code = errorCode(e);
        return code.equals("host") || code.equals("connect");
    }

    public static String join(String dir, String name) {
        return dir == null || dir.isEmpty() ? name : dir + "\\" + name;
    }

    /**
     * Vertaalt een fout naar een korte code voor de app:
     * host | connect | auth | guest | share | path | denied | other
     * ("guest": de server weigert gasttoegang, gebruikersnaam nodig)
     */
    public static String errorCode(Throwable e) {
        return errorCode(e, false);
    }

    /** Als hierboven; bij gasttoegang wordt een geweigerde aanmelding "guest". */
    public static String errorCode(Throwable e, boolean guest) {
        String code = rawErrorCode(e);
        if (guest && (code.equals("auth") || code.equals("guest") || code.equals("denied") || code.equals("reset"))) return "guest";
        return code.equals("reset") ? "connect" : code;
    }

    private static String rawErrorCode(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            // Windows 11 en veel NAS'en eisen ondertekening, en dat kan niet als gast.
            if (t instanceof SMB2GuestSigningRequiredException) return "guest";
            if (t instanceof UnknownHostException) return "host";
            if (t instanceof ConnectException || t instanceof SocketTimeoutException) return "connect";
            // Verbinding kwam er wel, maar de server brak ze af (vaak: gast geweigerd).
            if (t instanceof java.net.SocketException) return "reset";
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
