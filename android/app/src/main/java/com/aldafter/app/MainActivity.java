package com.aldafter.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int SURFACE_COLOR = Color.parseColor("#191919");

    private void applyDarkSystemBars() {
        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.getDecorView().setBackgroundColor(SURFACE_COLOR);
        window.setStatusBarColor(SURFACE_COLOR);
        window.setNavigationBarColor(SURFACE_COLOR);

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        applyDarkSystemBars();

        // Apply system status bar, navigation bar, display cutout, and IME keyboard
        // insets ONCE on the DecorView (Capacitor's SystemBars insetsHandling is disabled
        // in capacitor.config.ts so IME height is never subtracted twice).
        View decorView = getWindow().getDecorView();
        decorView.setBackgroundColor(SURFACE_COLOR);
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (view, windowInsets) -> {
            Insets systemBars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
            view.setPadding(
                systemBars.left,
                systemBars.top,
                systemBars.right,
                imeVisible ? Math.max(systemBars.bottom, ime.bottom) : systemBars.bottom
            );
            // Strip handled insets rather than returning CONSUMED so Chromium WebView
            // keeps recalculating layout without shrinking a second time for the IME.
            return new WindowInsetsCompat.Builder(windowInsets)
                .setInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                    Insets.NONE
                )
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .setVisible(WindowInsetsCompat.Type.ime(), false)
                .build();
        });
        ViewCompat.requestApplyInsets(decorView);

        // Handle Android Back button gracefully: dismiss open sheets/modals/sidebar or
        // navigate back inside the workspace before minimizing the app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){ try { return typeof window.__alDafterHandleBack === 'function' && window.__alDafterHandleBack() ? 'handled' : 'exit'; } catch (e) { return 'exit'; } })()",
                    result -> {
                        if (result == null || !result.contains("handled")) {
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        applyDarkSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyDarkSystemBars();
    }
}
