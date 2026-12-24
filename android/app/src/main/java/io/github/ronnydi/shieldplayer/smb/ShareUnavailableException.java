package io.github.ronnydi.shieldplayer.smb;

import androidx.annotation.OptIn;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSourceException;

/**
 * De netwerkmap is niet bereikbaar (server uit, ander netwerk). De speler
 * probeert dan niet opnieuw, maar meldt meteen een fout, zodat de app kan
 * zeggen waarom het nummer niet speelt.
 */
@OptIn(markerClass = UnstableApi.class)
public class ShareUnavailableException extends DataSourceException {

    public ShareUnavailableException(String message, Throwable cause) {
        super(message, cause, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED);
    }

    /** Staat er ergens in de keten van oorzaken een ShareUnavailableException? */
    public static boolean isIn(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof ShareUnavailableException) return true;
            if (t.getCause() == t) break;
        }
        return false;
    }
}
