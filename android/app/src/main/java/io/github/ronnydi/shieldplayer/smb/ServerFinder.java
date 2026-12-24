package io.github.ronnydi.shieldplayer.smb;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import com.getcapacitor.Logger;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Zoekt servers met gedeelde mappen (SMB) in het eigen netwerk, op drie manieren
 * tegelijk:
 *  - Bonjour/mDNS (_smb._tcp): NAS'en (Synology, QNAP…), macOS en Linux met
 *    Samba en Avahi melden zich zo met hun naam.
 *  - Poort 445 proberen op elk adres van het eigen subnet (hooguit /24): vindt
 *    ook Windows-pc's, die zich niet via mDNS melden.
 *  - NetBIOS-naamopvraag (UDP 137) voor adressen zonder naam: geeft de
 *    computernaam van Windows en Samba.
 * Duurt een paar seconden; het resultaat is een lijst adressen met (als die er
 * is) een naam.
 */
public final class ServerFinder {

    private static final String TAG = "ServerFinder";
    private static final int PORT = 445;
    private static final int CONNECT_TIMEOUT_MS = 500;
    private static final int MDNS_MS = 3000;

    public static final class Server {
        public final String host;
        public final String name;

        Server(String host, String name) {
            this.host = host;
            this.name = name;
        }
    }

    private ServerFinder() {}

    public static List<Server> find(Context ctx) {
        Map<String, String> names = new ConcurrentHashMap<>(); // ip → naam
        Set<String> found = Collections.newSetFromMap(new ConcurrentHashMap<>());

        // mDNS loopt op de achtergrond terwijl de poortscan bezig is.
        Thread mdns = new Thread(() -> browseMdns(ctx, names, found), "ShieldPlayer-mdns");
        mdns.start();

        List<String> candidates = subnetAddresses();
        ExecutorService pool = Executors.newFixedThreadPool(48);
        for (String ip : candidates) {
            pool.execute(() -> {
                if (portOpen(ip)) found.add(ip);
            });
        }
        pool.shutdown();
        try {
            pool.awaitTermination(15, TimeUnit.SECONDS);
            mdns.join(MDNS_MS + 4000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }

        // Namen opvragen voor wat nog geen naam heeft.
        ExecutorService nb = Executors.newFixedThreadPool(16);
        for (String ip : found) {
            if (names.containsKey(ip)) continue;
            nb.execute(() -> {
                String n = netbiosName(ip);
                if (n != null) names.put(ip, n);
            });
        }
        nb.shutdown();
        try {
            nb.awaitTermination(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }

        List<Server> out = new ArrayList<>();
        for (String ip : found) out.add(new Server(ip, names.get(ip)));
        out.sort((a, b) -> {
            // eerst met naam (alfabetisch), dan op adres
            if ((a.name == null) != (b.name == null)) return a.name == null ? 1 : -1;
            if (a.name != null) {
                int c = a.name.compareToIgnoreCase(b.name);
                if (c != 0) return c;
            }
            return Long.compare(ipValue(a.host), ipValue(b.host));
        });
        return out;
    }

    /* ------------------------------------------------------------------ subnet */

    /** Alle adressen van de eigen IPv4-netwerken (privé, hooguit /24 rond het eigen adres). */
    static List<String> subnetAddresses() {
        Set<String> out = new LinkedHashSet<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    InetAddress a = ia.getAddress();
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    int prefix = Math.max(24, Math.min(30, ia.getNetworkPrefixLength()));
                    long self = ipValue(a.getHostAddress());
                    long mask = (0xFFFFFFFFL << (32 - prefix)) & 0xFFFFFFFFL;
                    long net = self & mask;
                    long size = 1L << (32 - prefix);
                    for (long i = 1; i < size - 1; i++) {
                        long v = net + i;
                        if (v != self) out.add(ipString(v));
                    }
                }
            }
        } catch (Exception e) {
            Logger.warn(TAG, "Netwerk lezen mislukt: " + e.getMessage());
        }
        return new ArrayList<>(out);
    }

    private static boolean portOpen(String ip) {
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(ip, PORT), CONNECT_TIMEOUT_MS);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    static long ipValue(String ip) {
        String[] p = ip.split("\\.");
        if (p.length != 4) return 0;
        long v = 0;
        for (String s : p) v = (v << 8) | (Long.parseLong(s) & 0xFF);
        return v;
    }

    static String ipString(long v) {
        return ((v >> 24) & 0xFF) + "." + ((v >> 16) & 0xFF) + "." + ((v >> 8) & 0xFF) + "." + (v & 0xFF);
    }

    /* ------------------------------------------------------------------ mDNS */

    private static void browseMdns(Context ctx, Map<String, String> names, Set<String> found) {
        NsdManager nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
        if (nsd == null) return;
        Deque<NsdServiceInfo> toResolve = new ArrayDeque<>();
        NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String type) {}
            @Override public void onDiscoveryStopped(String type) {}
            @Override public void onStartDiscoveryFailed(String type, int code) { Logger.warn(TAG, "mDNS start mislukt: " + code); }
            @Override public void onStopDiscoveryFailed(String type, int code) {}
            @Override public void onServiceLost(NsdServiceInfo info) {}
            @Override public void onServiceFound(NsdServiceInfo info) {
                synchronized (toResolve) { toResolve.add(info); }
            }
        };
        try {
            nsd.discoverServices("_smb._tcp.", NsdManager.PROTOCOL_DNS_SD, listener);
        } catch (Exception e) {
            Logger.warn(TAG, "mDNS niet beschikbaar: " + e.getMessage());
            return;
        }
        long end = System.currentTimeMillis() + MDNS_MS;
        try {
            // NsdManager lost één dienst tegelijk op; daarom achter elkaar.
            while (System.currentTimeMillis() < end || !isEmpty(toResolve)) {
                NsdServiceInfo next;
                synchronized (toResolve) { next = toResolve.poll(); }
                if (next == null) {
                    if (System.currentTimeMillis() >= end) break;
                    Thread.sleep(100);
                    continue;
                }
                resolve(nsd, next, names, found);
                if (System.currentTimeMillis() > end + 3000) break; // niet eindeloos
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            try { nsd.stopServiceDiscovery(listener); } catch (Exception ignored) { /* al gestopt */ }
        }
    }

    private static boolean isEmpty(Deque<NsdServiceInfo> q) {
        synchronized (q) { return q.isEmpty(); }
    }

    @SuppressWarnings("deprecation") // resolveService: de nieuwe variant bestaat pas vanaf Android 14
    private static void resolve(NsdManager nsd, NsdServiceInfo info, Map<String, String> names, Set<String> found)
        throws InterruptedException {
        Object lock = new Object();
        boolean[] done = { false };
        nsd.resolveService(info, new NsdManager.ResolveListener() {
            @Override public void onResolveFailed(NsdServiceInfo s, int code) {
                synchronized (lock) { done[0] = true; lock.notifyAll(); }
            }
            @Override public void onServiceResolved(NsdServiceInfo s) {
                InetAddress a = s.getHost();
                if (a instanceof Inet4Address) {
                    String ip = a.getHostAddress();
                    found.add(ip);
                    names.put(ip, s.getServiceName());
                }
                synchronized (lock) { done[0] = true; lock.notifyAll(); }
            }
        });
        synchronized (lock) {
            if (!done[0]) lock.wait(2000);
        }
    }

    /* ------------------------------------------------------------------ NetBIOS */

    /** NetBIOS "node status" (UDP 137): de computernaam, of null. */
    static String netbiosName(String ip) {
        byte[] q = new byte[50];
        q[0] = 0x13; q[1] = 0x37;          // transactie-id
        q[5] = 1;                          // 1 vraag
        q[12] = 0x20;                      // naam van 32 tekens: "*" + nullen, gecodeerd
        q[13] = 'C'; q[14] = 'K';          // '*' = 0x2A → 'C','K'
        for (int i = 15; i < 45; i++) q[i] = 'A'; // 0x00 → 'A','A'
        q[45] = 0;                         // einde naam
        q[46] = 0; q[47] = 0x21;           // type NBSTAT
        q[48] = 0; q[49] = 1;              // klasse IN
        try (DatagramSocket s = new DatagramSocket()) {
            s.setSoTimeout(700);
            InetAddress a = InetAddress.getByName(ip);
            s.send(new DatagramPacket(q, q.length, a, 137));
            byte[] buf = new byte[1024];
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            s.receive(p);
            return parseNodeStatus(buf, p.getLength());
        } catch (Exception e) {
            return null;
        }
    }

    static String parseNodeStatus(byte[] b, int len) {
        // kop (12) + naam (34) + type/klasse (4) + ttl (4) + lengte (2) = 56, dan het aantal namen
        if (len < 57) return null;
        int count = b[56] & 0xFF;
        int off = 57;
        for (int i = 0; i < count && off + 18 <= len; i++, off += 18) {
            int suffix = b[off + 15] & 0xFF;
            boolean group = (b[off + 16] & 0x80) != 0;
            if (!group && (suffix == 0x00 || suffix == 0x20)) {
                String n = new String(b, off, 15, StandardCharsets.US_ASCII).trim();
                if (!n.isEmpty()) return n.toUpperCase(Locale.ROOT);
            }
        }
        return null;
    }
}
