package com.repostwiper.app

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var txtStatus: TextView
    private lateinit var txtCounter: TextView
    private lateinit var btnAction: Button
    private lateinit var btnReload: Button

    private var isCleaning = false

    private val SCRIPT_URL = "https://raw.githubusercontent.com/aurora-tecnologic/repost-wiper/main/cleaner.js"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        txtStatus = findViewById(R.id.txtStatus)
        txtCounter = findViewById(R.id.txtCounter)
        btnAction = findViewById(R.id.btnAction)
        btnReload = findViewById(R.id.btnReload)

        setupWebView()

        btnAction.setOnClickListener {
            if (!isCleaning) {
                startCleaning()
            } else {
                stopCleaning()
            }
        }

        btnReload.setOnClickListener {
            stopCleaning()
            webView.reload()
        }

        webView.loadUrl("https://www.tiktok.com/login")
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW

        settings.userAgentString =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                if (!url.startsWith("http://") && !url.startsWith("https://")) {
                    return true
                }
                return false
            }
        }
    }

    private fun startCleaning() {
        isCleaning = true
        btnAction.text = "DETENER"
        txtStatus.text = "Cargando motor de limpieza..."

        Thread {
            try {
                val script = URL(SCRIPT_URL).readText()
                runOnUiThread {
                    txtStatus.text = "Limpiando compartidos..."
                    webView.evaluateJavascript(script, null)
                }
            } catch (e: Exception) {
                runOnUiThread {
                    isCleaning = false
                    btnAction.text = "INICIAR LIMPIEZA"
                    txtStatus.text = "Error al cargar cleaner.js"
                    Toast.makeText(
                        this,
                        "Revisa tu conexión o la URL de cleaner.js",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }.start()
    }

    private fun stopCleaning() {
        isCleaning = false
        btnAction.text = "INICIAR LIMPIEZA"
        txtStatus.text = "Detenido por el usuario"
        webView.evaluateJavascript("if(window.stopCleaner) window.stopCleaner();", null)
    }

    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun onProgress(count: Int) {
            runOnUiThread {
                txtCounter.text = "$count eliminados"
            }
        }

        @JavascriptInterface
        fun onStatus(message: String) {
            runOnUiThread {
                txtStatus.text = message
            }
        }

        @JavascriptInterface
        fun onFinished(total: Int) {
            runOnUiThread {
                isCleaning = false
                btnAction.text = "INICIAR LIMPIEZA"
                txtStatus.text = "Finalizado ($total eliminados)"
            }
        }
    }
}
