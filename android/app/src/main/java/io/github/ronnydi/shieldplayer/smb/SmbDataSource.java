package io.github.ronnydi.shieldplayer.smb;

import android.content.Context;
import android.net.Uri;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSourceException;
import androidx.media3.datasource.DataSpec;
import com.hierynomus.msfscc.fileinformation.FileStandardInformation;
import com.hierynomus.smbj.share.File;
import java.io.IOException;

/**
 * Laat ExoPlayer rechtstreeks van een netwerkmap afspelen.
 * Adres: smb://&lt;share-id&gt;/pad/naar/nummer.flac (zie {@link #uriFor}).
 * Leest in blokken van 128 kB vooruit, zodat er niet voor elk klein stukje
 * een netwerkverzoek nodig is; spoelen = op een andere positie beginnen.
 */
@OptIn(markerClass = UnstableApi.class)
public final class SmbDataSource extends BaseDataSource {

    private static final int BUFFER = 128 * 1024;

    private final Context context;
    private final byte[] buffer = new byte[BUFFER];
    private int bufLen;
    private int bufPos;

    @Nullable
    private Uri uri;

    @Nullable
    private File file;

    private long position;
    private long remaining;
    private boolean opened;

    public SmbDataSource(Context context) {
        super(/* isNetwork= */ true);
        this.context = context.getApplicationContext();
    }

    /** Afspeeladres voor een bestand op een share. */
    public static Uri uriFor(String shareId, String smbPath) {
        Uri.Builder b = new Uri.Builder().scheme("smb").authority(shareId);
        for (String part : smbPath.split("\\\\")) if (!part.isEmpty()) b.appendPath(part);
        return b.build();
    }

    @Override
    public long open(DataSpec spec) throws IOException {
        uri = spec.uri;
        transferInitializing(spec);
        ShareConfig cfg = ShareStore.get(context, String.valueOf(spec.uri.getAuthority()));
        if (cfg == null) throw new DataSourceException(PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND);
        String path = String.valueOf(spec.uri.getPath());
        while (path.startsWith("/")) path = path.substring(1);
        path = path.replace('/', '\\');

        SmbConnections conns = SmbConnections.get();
        try {
            // Een verbroken verbinding (NAS sliep of herstartte) bouwt
            // SmbConnections zelf één keer opnieuw op.
            file = conns.open(cfg, path);
        } catch (IOException | RuntimeException e) {
            conns.forget(cfg.id);
            if (SmbConnections.isUnreachable(e)) throw new ShareUnavailableException("Netwerkmap niet bereikbaar: " + cfg.label(), e);
            if (e instanceof IOException) throw (IOException) e;
            throw new IOException(e);
        }
        long size = file.getFileInformation(FileStandardInformation.class).getEndOfFile();
        if (spec.position > size) throw new DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE);
        position = spec.position;
        remaining = spec.length != C.LENGTH_UNSET ? Math.min(spec.length, size - position) : size - position;
        bufLen = bufPos = 0;
        opened = true;
        transferStarted(spec);
        return remaining;
    }

    @Override
    public int read(byte[] target, int offset, int length) throws IOException {
        if (length == 0) return 0;
        if (remaining <= 0 || file == null) return C.RESULT_END_OF_INPUT;
        if (bufPos >= bufLen) {
            int want = (int) Math.min(BUFFER, remaining);
            int n = file.read(buffer, position, 0, want);
            if (n <= 0) return C.RESULT_END_OF_INPUT;
            bufLen = n;
            bufPos = 0;
        }
        int n = (int) Math.min(Math.min(length, bufLen - bufPos), remaining);
        System.arraycopy(buffer, bufPos, target, offset, n);
        bufPos += n;
        position += n;
        remaining -= n;
        bytesTransferred(n);
        return n;
    }

    @Nullable
    @Override
    public Uri getUri() {
        return uri;
    }

    @Override
    public void close() {
        uri = null;
        if (file != null) {
            try {
                file.close();
            } catch (Exception ignored) {
                // verbinding al weg
            }
            file = null;
        }
        if (opened) {
            opened = false;
            transferEnded();
        }
    }
}
