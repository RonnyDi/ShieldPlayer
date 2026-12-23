package io.github.ronnydi.shieldplayer.smb;

import android.content.Context;
import android.net.Uri;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.TransferListener;
import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Bronnen voor ExoPlayer: smb://… via {@link SmbDataSource}, al het andere
 * (content://, file://, http) via de standaardbron van Media3.
 */
@OptIn(markerClass = UnstableApi.class)
public final class ShieldDataSourceFactory implements DataSource.Factory {

    private final Context context;
    private final DefaultDataSource.Factory defaults;

    public ShieldDataSourceFactory(Context context) {
        this.context = context.getApplicationContext();
        // Internetradio: veel zenders sturen van http naar https door (of omgekeerd).
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setUserAgent("ShieldPlayer/1.0")
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(10_000)
            .setReadTimeoutMs(20_000);
        this.defaults = new DefaultDataSource.Factory(this.context, http);
    }

    @Override
    public DataSource createDataSource() {
        return new Routing(defaults.createDataSource(), new SmbDataSource(context));
    }

    private static final class Routing implements DataSource {

        private final DataSource standard;
        private final DataSource smb;

        @Nullable
        private DataSource active;

        Routing(DataSource standard, DataSource smb) {
            this.standard = standard;
            this.smb = smb;
        }

        @Override
        public void addTransferListener(TransferListener listener) {
            standard.addTransferListener(listener);
            smb.addTransferListener(listener);
        }

        @Override
        public long open(DataSpec spec) throws IOException {
            active = "smb".equals(spec.uri.getScheme()) ? smb : standard;
            return active.open(spec);
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (active == null) throw new IOException("Niet geopend");
            return active.read(buffer, offset, length);
        }

        @Nullable
        @Override
        public Uri getUri() {
            return active == null ? null : active.getUri();
        }

        @Override
        public Map<String, List<String>> getResponseHeaders() {
            return active == null ? Collections.emptyMap() : active.getResponseHeaders();
        }

        @Override
        public void close() throws IOException {
            if (active == null) return;
            try {
                active.close();
            } finally {
                active = null;
            }
        }
    }
}
