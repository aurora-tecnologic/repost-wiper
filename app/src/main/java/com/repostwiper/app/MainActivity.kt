package com.repostwiper.app

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.button.MaterialButton
import com.google.android.material.progressindicator.LinearProgressIndicator

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var txtStatus: TextView
    private lateinit var txtCounter: TextView
    private lateinit var txtConnection: TextView
    private lateinit var txtRunState: TextView
    private lateinit var txtPercent: TextView
    private lateinit var txtProgressHint: TextView
    private lateinit var txtPreview: TextView
    private lateinit var progress: LinearProgressIndicator
    private lateinit var sandPreview: SandDissolveView
    private lateinit var btnLogin: MaterialButton
    private lateinit var btnAction: MaterialButton
    private lateinit var btnReload: MaterialButton
    private var isCleaning = false
    private var loggedIn = false
    private var removed = 0

    private val scriptUrl = "https://raw.githubusercontent.com/aurora-tecnologic/repost-wiper/main/cleaner.js"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        txtStatus = findViewById(R.id.txtStatus)
        txtCounter = findViewById(R.id.txtCounter)
        txtConnection = findViewById(R.id.txtConnection)
        txtRunState = findViewById(R.id.txtRunState)
        txtPercent = findViewById(R.id.txtPercent)
        txtProgressHint = findViewById(R.id.txtProgressHint)
        txtPreview = findViewById(R.id.txtPreview)
        progress = findViewById(R.id.progressCleaning)
        sandPreview = findViewById(R.id.sandPreview)
        btnLogin = findViewById(R.id.btnLogin)
        btnAction = findViewById(R.id.btnAction)
        btnReload = findViewById(R.id.btnReload)

        setupWebView()
        btnLogin.setOnClickListener { showTikTok() }
        btnAction.setOnClickListener {
            if (isCleaning) stopCleaning() else startCleaning()
        }
        btnReload.setOnClickListener {
            if (webView.visibility == android.view.View.VISIBLE) webView.reload()
            else Toast.makeText(this, "Abre primero la pestaña TikTok para actualizar.", Toast.LENGTH_SHORT).show()
        }

        findViewById<BottomNavigationView>(R.id.bottomNav).setOnItemSelectedListener { item ->
            when (item.itemId) {
                R.id.nav_home -> {
                    webView.visibility = android.view.View.GONE
                    findViewById<android.view.View>(R.id.dashboardScroll).visibility = android.view.View.VISIBLE
                    true
                }
                R.id.nav_account -> { showTikTok(); true }
                R.id.nav_help -> {
                    Toast.makeText(this, "1. Conecta TikTok. 2. Abre tu perfil y Compartidos. 3. Inicia y supervisa la limpieza.", Toast.LENGTH_LONG).show()
                    true
                }
                else -> false
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = WebSettings.getDefaultUserAgent(this@MainActivity)
        }
        webView.settings.apply {
            userAgentString = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                val fullUrl = url.toString()
                val host = url.host?.lowercase() ?: ""
                if (url.scheme != "https" && url.scheme != "http") {
                    return true
                }
                if (host.contains("play.google.com") || host.contains("market.android.com") || host.contains("onelink.me") || host.contains("app.link") || fullUrl.contains("tiktok.com/download")) {
                    return true
                }
                if (host == "m.tiktok.com") {
                    view?.loadUrl(fullUrl.replace("https://m.tiktok.com", "https://www.tiktok.com"))
                    return true
                }
                return false
            }
            override fun onPageFinished(view: WebView?, url: String?) {
                val isTikTok = url?.contains("tiktok.com") == true
                if (isTikTok) {
                    view?.evaluateJavascript(
                        "(function(){var m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';document.head.appendChild(m);}m.content='width=1280';})();",
                        null
                    )
                    loggedIn = true
                    txtConnection.text = "● TikTok abierto"
                    txtConnection.setTextColor(Color.rgb(30, 135, 91))
                    btnAction.isEnabled = true
                    txtStatus.text = "Página abierta. Entra a tu perfil y selecciona Compartidos."
                }
            }
        }
    }

    private fun showTikTok() {
        findViewById<android.view.View>(R.id.dashboardScroll).visibility = android.view.View.GONE
        webView.visibility = android.view.View.VISIBLE
        if (webView.url.isNullOrBlank()) webView.loadUrl("https://www.tiktok.com/login")
    }

    private fun startCleaning() {
        if (!loggedIn || webView.visibility != android.view.View.VISIBLE) {
            Toast.makeText(this, "Abre TikTok e inicia sesión primero.", Toast.LENGTH_LONG).show()
            showTikTok()
            return
        }
        isCleaning = true
        btnAction.text = "Detener"
        txtRunState.text = "EN CURSO"
        txtStatus.text = "Cargando el motor de limpieza…"
        txtProgressHint.text = "El progreso se actualizará al retirar compartidos."
        Thread {
            try {
                val connection = java.net.URL(scriptUrl).openConnection()
                connection.connectTimeout = 10000
                connection.readTimeout = 15000
                val script = connection.getInputStream().bufferedReader().use { it.readText() }
                runOnUiThread {
                    if (isCleaning) webView.evaluateJavascript(script, null)
                }
            } catch (e: Exception) {
                runOnUiThread {
                    isCleaning = false
                    btnAction.text = "Iniciar limpieza"
                    txtRunState.text = "ERROR"
                    txtStatus.text = "No se pudo descargar cleaner.js."
                    Toast.makeText(this, "Comprueba tu conexión y el repositorio del motor.", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    private fun stopCleaning() {
        isCleaning = false
        btnAction.text = "Iniciar limpieza"
        txtRunState.text = "PAUSADO"
        txtStatus.text = "Limpieza detenida por ti."
        webView.evaluateJavascript("if(window.stopCleaner) window.stopCleaner();", null)
    }

    private fun updateProgress(count: Int) {
        removed = count.coerceAtLeast(0)
        txtCounter.text = removed.toString()
        // El motor no conoce el total de compartidos, así que no se inventa un porcentaje.
        txtPercent.text = "—"
        progress.isIndeterminate = true
        txtProgressHint.text = "$removed retirados · total por determinar"
    }

    override fun onBackPressed() {
        if (webView.visibility == android.view.View.VISIBLE) {
            webView.visibility = android.view.View.GONE
            findViewById<android.view.View>(R.id.dashboardScroll).visibility = android.view.View.VISIBLE
        } else super.onBackPressed()
    }

    inner class AndroidBridge {
        @JavascriptInterface fun onProgress(count: Int) {
            runOnUiThread {
                updateProgress(count)
                sandPreview.playDissolve()
                txtPreview.text = "¡Compartido retirado! Mira cómo se deshace en partículas."
            }
        }
        @JavascriptInterface fun onStatus(message: String) {
            runOnUiThread { txtStatus.text = message }
        }
        @JavascriptInterface fun onFinished(total: Int) {
            runOnUiThread {
                isCleaning = false
                btnAction.text = "Iniciar limpieza"
                txtRunState.text = "FINALIZADO"
                txtStatus.text = "Proceso terminado. $total compartidos retirados."
                txtPercent.text = "✓"
                progress.isIndeterminate = false
                progress.progress = 100
                txtProgressHint.text = "Sesión de limpieza finalizada."
            }
        }
    }
}
