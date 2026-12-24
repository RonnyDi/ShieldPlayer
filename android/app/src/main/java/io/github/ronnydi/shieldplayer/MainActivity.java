package io.github.ronnydi.shieldplayer;

import android.os.Bundle;
import android.view.KeyEvent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.lang.ref.WeakReference;

public class MainActivity extends BridgeActivity {

    private static WeakReference<MainActivity> current = new WeakReference<>(null);
    private boolean resumed;

    /** Na "Stoppen" op de Nu aan het spelen-kaart: app dicht als die niet in beeld is. */
    static void finishIfInBackground() {
        MainActivity a = current.get();
        if (a != null && !a.resumed && !a.isFinishing()) a.finishAndRemoveTask();
    }

    @Override
    public void onResume() {
        super.onResume();
        resumed = true;
    }

    @Override
    public void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override
    public void onDestroy() {
        if (current.get() == this) current.clear();
        super.onDestroy();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Eigen plugins moeten vóór super.onCreate() geregistreerd zijn.
        registerPlugin(MusicLibraryPlugin.class);
        registerPlugin(NativePlayerPlugin.class);
        registerPlugin(NetworkSharesPlugin.class);
        registerPlugin(CoverArtPlugin.class);
        super.onCreate(savedInstanceState);
        current = new WeakReference<>(this);
        EdgeToEdge.enable(this);
        if (bridge != null) bridge.setWebViewClient(new ShieldWebViewClient(bridge));
    }

    /** Play/pauze, volgende enz. van de remote rechtstreeks naar de native speler. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (NativePlayerPlugin.handleMediaKey(event)) return true;
        return super.dispatchKeyEvent(event);
    }
}
