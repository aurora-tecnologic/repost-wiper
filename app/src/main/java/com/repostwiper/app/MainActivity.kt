package com.repostwiper.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.button.MaterialButton
import com.google.android.material.progressindicator.LinearProgressIndicator
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var dashboardHost: View
    private lateinit var dashboardScroll: View
    private lateinit var bottomNav: BottomNavigationView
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

    private lateinit var prefs: SharedPreferences
    private val handler = Handler(Looper.getMainLooper())

    private var isCleaning = false
    private var isScanning = false
    private var loggedIn = false
    private var sessionRemoved = 0
    private var currentTarget = TARGET_REPOSTS
    private var detectedReposts = 0
    private var detectedFavorites = 0

    private val scriptUrl = "https://raw.githubusercontent.com/aurora-tecnologic/repost-wiper/main/cleaner.js"

    companion object {
        private const val PREFS_NAME = "repostwiper_prefs"
        private const val KEY_QUOTA_USED = "quota_used"
        private const val KEY_COOLDOWN_UNTIL = "cooldown_until"
        private const val KEY_WINDOW_START = "window_start"
        private const val KEY_DETECTED_REPOSTS = "detected_reposts"
        private const val KEY_DETECTED_FAVORITES = "detected_favorites"
        private const val KEY_LAST_TARGET = "last_target"
        private const val TARGET_REPOSTS = "reposts"
        private const val TARGET_FAVORITES = "favorites"
        private const val MAX_QUOTA = 250
        private const val COOLDOWN_MS = 3L * 60L * 60L * 1000L
    }

    private val statusPoller = object : Runnable {
        override fun run() {
            checkSessionFromCookies()
            refreshQuotaWindow()
            updateHeaderAndQuotaUi()
            handler.postDelayed(this, 2500L)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        detectedReposts = prefs.getInt(KEY_DETECTED_REPOSTS, 0)
        detectedFavorites = prefs.getInt(KEY_DETECTED_FAVORITES, 0)
        currentTarget = prefs.getString(KEY_LAST_TARGET, TARGET_REPOSTS) ?: TARGET_REPOSTS

        dashboardHost = findViewById(R.id.dashboardHost)
        dashboardScroll = findViewById(R.id.dashboardScroll)
        bottomNav = findViewById(R.id.bottomNav)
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

        ViewCompat.setOnApplyWindowInsetsListener(dashboardHost) { view, insets ->
            val topInset = insets.getInsets(WindowInsetsCompat.Type.statusBars()).top
            view.setPadding(view.paddingLeft, topInset, view.paddingRight, view.paddingBottom)
            insets
        }

        btnReload.text = "Detectar videos"

        setupWebView()
        webView.visibility = View.INVISIBLE

        btnLogin.setOnClickListener {
            bottomNav.selectedItemId = R.id.nav_account
            showTikTok()
        }

        btnAction.setOnClickListener {
            if (isCleaning) {
                stopAllTasks("Limpieza detenida por ti.")
            } else {
                showTargetPicker(isCleanAction = true)
            }
        }

        btnReload.setOnClickListener {
            if (isScanning) {
                stopAllTasks("Detección cancelada.")
            } else {
                showTargetPicker(isCleanAction = false)
            }
        }

        bottomNav.setOnItemSelectedListener { item ->
            when (item.itemId) {
                R.id.nav_home -> {
                    showHome()
                    true
                }
                R.id.nav_account -> {
                    showTikTok()
                    true
                }
                R.id.nav_help -> {
                    showHelpDialog()
                    false
                }
                else -> false
            }
        }

        bottomNav.setOnItemReselectedListener { item ->
            if (item.itemId == R.id.nav_account) {
                webView.reload()
                Toast.makeText(this, "Recargando TikTok...", Toast.LENGTH_SHORT).show()
            }
        }

        checkSessionFromCookies()
        refreshQuotaWindow()
        updateHeaderAndQuotaUi()

        if (loggedIn) {
            webView.loadUrl("https://www.tiktok.com/")
        }

        handler.postDelayed(statusPoller, 1500L)
    }

    override fun onDestroy() {
        handler.removeCallbacks(statusPoller)
        super.onDestroy()
    }

    private fun targetLabelPlural(target: String = currentTarget): String {
        return if (target == TARGET_FAVORITES) "guardados" else "compartidos"
    }

    private fun targetLabelSingular(target: String = currentTarget): String {
        return if (target == TARGET_FAVORITES) "Guardado" else "Compartido"
    }

    private fun getDetectedFor(target: String = currentTarget): Int {
        return if (target == TARGET_FAVORITES) detectedFavorites else detectedReposts
    }

    private fun setDetectedFor(target: String, value: Int) {
        val cleanVal = value.coerceAtLeast(0)
        if (target == TARGET_FAVORITES) {
            detectedFavorites = cleanVal
            prefs.edit().putInt(KEY_DETECTED_FAVORITES, cleanVal).apply()
        } else {
            detectedReposts = cleanVal
            prefs.edit().putInt(KEY_DETECTED_REPOSTS, cleanVal).apply()
        }
    }

    private fun showTargetPicker(isCleanAction: Boolean) {
        if (!ensureTikTokLoadedForAutomation()) return

        val title = if (isCleanAction) "¿Qué deseas limpiar?" else "¿Qué deseas detectar?"
        val options = arrayOf(
            if (isCleanAction) "Compartidos (del más viejo al más reciente)" else "Contar Compartidos",
            if (isCleanAction) "Guardados / Favoritos (del más viejo al más reciente)" else "Contar Guardados (Favoritos)"
        )

        AlertDialog.Builder(this)
            .setTitle(title)
            .setItems(options) { _, which ->
                currentTarget = if (which == 1) TARGET_FAVORITES else TARGET_REPOSTS
                prefs.edit().putString(KEY_LAST_TARGET, currentTarget).apply()
                updateHeaderAndQuotaUi()
                if (isCleanAction) {
                    startCleaning(currentTarget)
                } else {
                    startScan(currentTarget)
                }
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString =
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                val fullUrl = url.toString()
                val host = url.host?.lowercase() ?: ""

                if (url.scheme != "https" && url.scheme != "http") return true
                if (host.contains("play.google.com") ||
                    host.contains("market.android.com") ||
                    host.contains("onelink.me") ||
                    host.contains("app.link") ||
                    fullUrl.contains("tiktok.com/download")
                ) {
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
                    checkSessionFromCookies()
                    updateHeaderAndQuotaUi()
                }
            }
        }
    }

    private fun checkSessionFromCookies(): Boolean {
        val cookies = CookieManager.getInstance().getCookie("https://www.tiktok.com") ?: ""
        val hasSessionCookie =
            cookies.contains("sessionid=") ||
                cookies.contains("sid_tt=") ||
                cookies.contains("sessionid_ss=")

        val wasLoggedIn = loggedIn
        loggedIn = hasSessionCookie

        if (loggedIn && !wasLoggedIn && !isCleaning && !isScanning) {
            txtStatus.text = "Sesión detectada. Elige detectar o limpiar Compartidos / Guardados."
        }
        return loggedIn
    }

    private fun refreshQuotaWindow() {
        val now = System.currentTimeMillis()
        val used = prefs.getInt(KEY_QUOTA_USED, 0)
        val cooldownUntil = prefs.getLong(KEY_COOLDOWN_UNTIL, 0L)
        val windowStart = prefs.getLong(KEY_WINDOW_START, 0L)

        if (cooldownUntil > 0L && now >= cooldownUntil) {
            resetQuota()
            return
        }
        if (used > 0 && windowStart > 0L && (now - windowStart) >= COOLDOWN_MS) {
            resetQuota()
        }
    }

    private fun resetQuota() {
        prefs.edit()
            .putInt(KEY_QUOTA_USED, 0)
            .putLong(KEY_COOLDOWN_UNTIL, 0L)
            .putLong(KEY_WINDOW_START, 0L)
            .apply()
    }

    private fun getRemainingCooldownMs(): Long {
        val cooldownUntil = prefs.getLong(KEY_COOLDOWN_UNTIL, 0L)
        val remaining = cooldownUntil - System.currentTimeMillis()
        return if (remaining > 0L) remaining else 0L
    }

    private fun formatRemainingTime(ms: Long): String {
        val totalMinutes = ((ms + 59_999L) / 60_000L).coerceAtLeast(1L)
        val hours = totalMinutes / 60L
        val minutes = totalMinutes % 60L
        return if (hours > 0) "${hours}h ${minutes}m" else "${minutes}m"
    }

    private fun updateHeaderAndQuotaUi() {
        val quotaUsed = prefs.getInt(KEY_QUOTA_USED, 0)
        val remainingCooldown = getRemainingCooldownMs()
        val currentDetected = getDetectedFor()
        val label = targetLabelPlural()

        if (loggedIn) {
            btnLogin.text = "Ver TikTok"
            btnAction.isEnabled = true
            val countSuffix = if (currentDetected > 0) " ($currentDetected)" else ""
            txtConnection.text = "● Activo$countSuffix"
            txtConnection.setTextColor(Color.rgb(30, 135, 91))
        } else {
            btnLogin.text = "Conectar TikTok"
            txtConnection.text = "● Sin conectar"
            txtConnection.setTextColor(Color.rgb(180, 70, 70))
        }

        if (!isCleaning && !isScanning) {
            if (remainingCooldown > 0L) {
                txtRunState.text = "PAUSA 3H"
                txtProgressHint.text =
                    "Límite seguro $quotaUsed/$MAX_QUOTA · Disponible en ${formatRemainingTime(remainingCooldown)}"
            } else if (currentDetected > 0) {
                txtProgressHint.text =
                    "$currentDetected $label detectados · Cuota segura: $quotaUsed/$MAX_QUOTA"
            } else if (quotaUsed > 0) {
                txtProgressHint.text = "Cuota usada en esta ventana: $quotaUsed/$MAX_QUOTA"
            }
        }
    }

    private fun showHome() {
        webView.visibility = View.INVISIBLE
        dashboardScroll.visibility = View.VISIBLE
        checkSessionFromCookies()
        refreshQuotaWindow()
        updateHeaderAndQuotaUi()
    }

    private fun showTikTok() {
        dashboardScroll.visibility = View.GONE
        webView.visibility = View.VISIBLE
        if (webView.url.isNullOrBlank()) {
            val targetUrl = if (checkSessionFromCookies()) "https://www.tiktok.com/" else "https://www.tiktok.com/login"
            webView.loadUrl(targetUrl)
        }
    }

    private fun ensureTikTokLoadedForAutomation(): Boolean {
        if (!checkSessionFromCookies()) {
            Toast.makeText(this, "Inicia sesión en TikTok primero.", Toast.LENGTH_LONG).show()
            bottomNav.selectedItemId = R.id.nav_account
            showTikTok()
            return false
        }
        if (webView.url.isNullOrBlank() || webView.url?.contains("tiktok.com") != true) {
            webView.loadUrl("https://www.tiktok.com/")
            Toast.makeText(this, "Abriendo TikTok... espera 3 segundos y vuelve a tocar.", Toast.LENGTH_LONG).show()
            return false
        }
        return true
    }

    private fun startScan(target: String) {
        if (isCleaning) {
            Toast.makeText(this, "Detén la limpieza antes de detectar videos.", Toast.LENGTH_SHORT).show()
            return
        }

        isScanning = true
        btnReload.text = "Detener detección"
        txtRunState.text = "ESCANEANDO"
        txtStatus.text = "Entrando a ${targetLabelPlural(target)} y contando videos..."
        progress.isIndeterminate = true
        txtPercent.text = "…"

        injectRemoteScript(mode = "scan", target = target, maxQuota = MAX_QUOTA)
    }

    private fun startCleaning(target: String) {
        if (isScanning) {
            stopAllTasks("Cambiando a limpieza...")
        }

        refreshQuotaWindow()
        val remainingCooldown = getRemainingCooldownMs()
        val quotaUsed = prefs.getInt(KEY_QUOTA_USED, 0)
        val remainingQuota = (MAX_QUOTA - quotaUsed).coerceAtLeast(0)

        if (remainingCooldown > 0L || remainingQuota <= 0) {
            showCooldownDialog(remainingCooldown)
            return
        }

        isCleaning = true
        sessionRemoved = 0
        txtCounter.text = "0"
        btnAction.text = "Detener"
        txtRunState.text = if (target == TARGET_FAVORITES) "GUARDADOS" else "COMPARTIDOS"
        txtStatus.text = "Preparando limpieza de ${targetLabelPlural(target)}..."
        txtProgressHint.text = "Cuota disponible: $remainingQuota de $MAX_QUOTA · Del más viejo al más reciente"
        progress.isIndeterminate = true

        injectRemoteScript(mode = "clean", target = target, maxQuota = remainingQuota)
    }

    private fun injectRemoteScript(mode: String, target: String, maxQuota: Int) {
        Thread {
            try {
                val urlWithBust = "$scriptUrl?t=${System.currentTimeMillis()}"
                val connection = URL(urlWithBust).openConnection()
                connection.connectTimeout = 10000
                connection.readTimeout = 15000
                val script = connection.getInputStream().bufferedReader().use { it.readText() }
                val bootstrap =
                    "window.__rwMode='$mode';window.__rwTarget='$target';window.__rwMaxQuota=$maxQuota;\n$script"

                runOnUiThread {
                    if (isCleaning || isScanning) {
                        webView.evaluateJavascript(bootstrap, null)
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    isCleaning = false
                    isScanning = false
                    btnAction.text = "Iniciar limpieza"
                    btnReload.text = "Detectar videos"
                    txtRunState.text = "ERROR"
                    txtStatus.text = "No se pudo descargar cleaner.js."
                    progress.isIndeterminate = false
                    Toast.makeText(this, "Comprueba tu conexión a internet.", Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    private fun stopAllTasks(message: String) {
        isCleaning = false
        isScanning = false
        btnAction.text = "Iniciar limpieza"
        btnReload.text = "Detectar videos"
        txtRunState.text = "PAUSADO"
        txtStatus.text = message
        progress.isIndeterminate = false
        webView.evaluateJavascript("if(window.stopCleaner) window.stopCleaner();", null)
        updateHeaderAndQuotaUi()
    }

    private fun showCooldownDialog(remainingMs: Long) {
        val waitText = if (remainingMs > 0L) formatRemainingTime(remainingMs) else "3h 0m"
        AlertDialog.Builder(this)
            .setTitle("Pausa preventiva de 3 horas")
            .setMessage(
                "Ya alcanzaste el límite recomendado de $MAX_QUOTA acciones en este bloque.\n\n" +
                    "Tiempo restante para recargar la cuota: $waitText.\n\n" +
                    "Esperar evita bloqueos temporales silenciosos en TikTok."
            )
            .setPositiveButton("Entendido", null)
            .setNegativeButton("Reiniciar cuota ahora") { _, _ ->
                resetQuota()
                updateHeaderAndQuotaUi()
                Toast.makeText(this, "Cuota reiniciada. Toca Iniciar limpieza si deseas continuar.", Toast.LENGTH_SHORT).show()
            }
            .show()
    }

    private fun showHelpDialog() {
        val quotaUsed = prefs.getInt(KEY_QUOTA_USED, 0)
        val remainingCooldown = getRemainingCooldownMs()
        val quotaState = if (remainingCooldown > 0L) {
            "En pausa (${formatRemainingTime(remainingCooldown)} restantes)"
        } else {
            "$quotaUsed / $MAX_QUOTA usados en este bloque"
        }

        val helpText = """
            1. Conecta tu cuenta
            Abre la pestaña TikTok e inicia sesión. La app detecta tu sesión automáticamente.

            2. Compartidos y Guardados (Favoritos)
            Al tocar "Detectar videos" o "Iniciar limpieza", puedes elegir entre:
            • Compartidos: quita el botón amarillo con chulito del más viejo al más reciente.
            • Guardados (Favoritos): quita el marcador amarillo de tus videos guardados del más viejo al más reciente.

            3. Seguridad contra toques accidentales
            El motor bloquea botones de Me gusta, Comentarios, Enviar y redes sociales, y solo cuenta un borrado cuando verifica que el ícono cambió.

            4. Protección de cuenta (250 cada 3 horas)
            • Límite por bloque: 250 acciones.
            • Pausa recomendada: 3 horas entre bloques y ~15s cada 25 videos.
            • Estado actual: $quotaState.

            5. Recargar TikTok
            Toca dos veces la pestaña TikTok en la barra inferior si necesitas refrescar la página.
        """.trimIndent()

        AlertDialog.Builder(this)
            .setTitle("Ayuda e información")
            .setMessage(helpText)
            .setPositiveButton("Entendido", null)
            .setNeutralButton("Recargar TikTok") { _, _ ->
                webView.reload()
                Toast.makeText(this, "Recargando TikTok...", Toast.LENGTH_SHORT).show()
            }
            .show()
    }

    private fun updateProgress(count: Int) {
        val newCount = count.coerceAtLeast(0)
        val delta = (newCount - sessionRemoved).coerceAtLeast(0)
        sessionRemoved = newCount

        if (delta > 0) {
            val now = System.currentTimeMillis()
            val prevUsed = prefs.getInt(KEY_QUOTA_USED, 0)
            val newUsed = (prevUsed + delta).coerceAtMost(MAX_QUOTA)
            val editor = prefs.edit().putInt(KEY_QUOTA_USED, newUsed)
            if (prevUsed == 0 || prefs.getLong(KEY_WINDOW_START, 0L) == 0L) {
                editor.putLong(KEY_WINDOW_START, now)
            }
            if (newUsed >= MAX_QUOTA) {
                editor.putLong(KEY_COOLDOWN_UNTIL, now + COOLDOWN_MS)
            }
            editor.apply()

            val currentDetected = getDetectedFor()
            if (currentDetected > 0) {
                setDetectedFor(currentTarget, currentDetected - delta)
            }
        }

        val quotaUsed = prefs.getInt(KEY_QUOTA_USED, 0)
        val remainingDetected = getDetectedFor()
        txtCounter.text = sessionRemoved.toString()

        val initialTarget = sessionRemoved + remainingDetected
        if (initialTarget > 0) {
            val pct = ((sessionRemoved * 100) / initialTarget).coerceIn(0, 100)
            progress.isIndeterminate = false
            progress.progress = pct
            txtPercent.text = "$pct%"
            txtProgressHint.text =
                "$sessionRemoved retirados · Restan $remainingDetected ${targetLabelPlural()} · Cuota: $quotaUsed/$MAX_QUOTA"
        } else {
            progress.isIndeterminate = true
            txtPercent.text = "—"
            txtProgressHint.text = "$sessionRemoved retirados · Cuota: $quotaUsed/$MAX_QUOTA"
        }
        updateHeaderAndQuotaUi()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webView.visibility == View.VISIBLE) {
            if (webView.canGoBack()) {
                webView.goBack()
            } else {
                bottomNav.selectedItemId = R.id.nav_home
                showHome()
            }
        } else {
            super.onBackPressed()
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun onDetected(total: Int) {
            runOnUiThread {
                setDetectedFor(currentTarget, total)
                updateHeaderAndQuotaUi()
            }
        }

        @JavascriptInterface
        fun onScanFinished(total: Int) {
            runOnUiThread {
                isScanning = false
                btnReload.text = "Detectar videos"
                setDetectedFor(currentTarget, total)
                val label = targetLabelPlural()
                progress.isIndeterminate = false
                progress.progress = if (total > 0) 100 else 0
                txtPercent.text = "$total"
                txtRunState.text = "DETECTADO"
                txtStatus.text = if (total > 0) {
                    "Se detectaron $total $label listos para limpiar."
                } else {
                    "No se encontraron $label en tu perfil."
                }
                updateHeaderAndQuotaUi()
            }
        }

        @JavascriptInterface
        fun onProgress(count: Int) {
            runOnUiThread {
                updateProgress(count)
                sandPreview.playDissolve()
                txtPreview.text = "¡${targetLabelSingular()} #$count retirado! (del más viejo al más reciente)"
            }
        }

        @JavascriptInterface
        fun onStatus(message: String) {
            runOnUiThread { txtStatus.text = message }
        }

        @JavascriptInterface
        fun onQuotaReached(totalInSession: Int) {
            runOnUiThread {
                isCleaning = false
                btnAction.text = "Iniciar limpieza"
                val now = System.currentTimeMillis()
                prefs.edit()
                    .putInt(KEY_QUOTA_USED, MAX_QUOTA)
                    .putLong(KEY_COOLDOWN_UNTIL, now + COOLDOWN_MS)
                    .apply()
                txtRunState.text = "PAUSA 3H"
                txtStatus.text = "Límite seguro de $MAX_QUOTA alcanzado ($totalInSession retirados ahora). Espera 3 horas."
                progress.isIndeterminate = false
                progress.progress = 100
                txtPercent.text = "250"
                updateHeaderAndQuotaUi()
                showCooldownDialog(COOLDOWN_MS)
            }
        }

        @JavascriptInterface
        fun onFinished(total: Int) {
            runOnUiThread {
                isCleaning = false
                isScanning = false
                btnAction.text = "Iniciar limpieza"
                btnReload.text = "Detectar videos"
                txtRunState.text = "FINALIZADO"
                val actualStatus = txtStatus.text?.toString() ?: ""
                if (total > 0 || (!actualStatus.startsWith("Detenido") && !actualStatus.startsWith("No veo"))) {
                    txtStatus.text = "Proceso terminado. $total ${targetLabelPlural()} retirados."
                }
                txtPercent.text = "✓"
                progress.isIndeterminate = false
                progress.progress = 100
                updateHeaderAndQuotaUi()
            }
        }
    }
}
