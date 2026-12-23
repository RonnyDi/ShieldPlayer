package io.github.ronnydi.shieldplayer;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/** Capacitor's WebViewClient, plus onze routes voor audio en hoezen. */
public class ShieldWebViewClient extends BridgeWebViewClient {

    private final MediaRequestHandler media;

    public ShieldWebViewClient(Bridge bridge) {
        super(bridge);
        media = new MediaRequestHandler(bridge.getContext());
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        WebResourceResponse r = media.handle(request);
        return r != null ? r : super.shouldInterceptRequest(view, request);
    }
}
