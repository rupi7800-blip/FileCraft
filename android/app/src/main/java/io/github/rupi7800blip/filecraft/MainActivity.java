package io.github.rupi7800blip.filecraft;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileCraftPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Il tasto "indietro" chiude prima riquadri e documento, poi l'app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                bridge.getWebView().evaluateJavascript("window.fcIndietro ? window.fcIndietro() : false", gestito -> {
                    if (!"true".equals(gestito)) moveTaskToBack(true);
                });
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        setIntent(intent);
        super.onNewIntent(intent);
    }
}
