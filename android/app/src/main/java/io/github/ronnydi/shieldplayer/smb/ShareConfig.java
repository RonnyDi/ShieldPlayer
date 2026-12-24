package io.github.ronnydi.shieldplayer.smb;

/**
 * Eén gedeelde netwerkmap (SMB), zoals de gebruiker hem invult.
 * Bewust zonder Android-afhankelijkheden, zodat de SMB-kern ook op een
 * gewone JVM te testen is.
 */
public class ShareConfig {

    public String id = ""; // kort, alleen [a-z0-9]: wordt de "host" in smb://<id>/pad
    public String host = ""; // IP-adres of naam van de NAS
    public String share = ""; // naam van de gedeelde map
    public String path = ""; // optionele submap, met / of \
    public String username = ""; // leeg = gast
    public String password = "";
    public String domain = "";

    /** Zonder gebruikersnaam meldt de app zich als gast aan. */
    public boolean isGuest() {
        return username == null || username.trim().isEmpty();
    }

    /** Submap genormaliseerd naar SMB-notatie: "Muziek\Pop" (zonder voorloop-/achterloopteken). */
    public String rootPath() {
        String p = path == null ? "" : path.trim().replace('/', '\\');
        while (p.startsWith("\\")) p = p.substring(1);
        while (p.endsWith("\\")) p = p.substring(0, p.length() - 1);
        return p;
    }

    /** Leesbare naam, bijv. "NAS › music › Pop". */
    public String label() {
        String root = rootPath();
        return host + " › " + share + (root.isEmpty() ? "" : " › " + root.replace("\\", " › "));
    }
}
