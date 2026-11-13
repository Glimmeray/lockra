package dev.lockra.mobile

import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var core: NativeCore
    private lateinit var web: WebView
    @Volatile private var reply: JavaScriptReplyProxy? = null
    @Volatile private var startError: String? = null
    @Volatile private var destroyed = false
    @Volatile private var foreground = false

    override fun onCreate(savedInstanceState: Bundle?) {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        check(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            "Update Android System WebView to use Lockra"
        }
        core = NativeCore(applicationContext) { message -> if (!destroyed) reply?.postMessage(message) }
        worker.execute {
            val data = File(noBackupFilesDir, "vault").apply { check(isDirectory || mkdirs()) }
            val config = File(noBackupFilesDir, "config").apply { check(isDirectory || mkdirs()) }
            startError = core.start(data.absolutePath, config.absolutePath, BuildConfig.VERSION_NAME).takeIf { it.isNotEmpty() }
        }
        web = WebView(this)
        setContentView(web)
        ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { content, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            content.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom))
            insets
        }
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
        }
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                reply = null
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = !isLocal(request.url)

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                if (isLocal(request.url)) assets.shouldInterceptRequest(request.url)?.let { return it }
                return WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
        }
        WebViewCompat.addWebMessageListener(web, "lockraAndroid", setOf(ORIGIN)) { _, message, source, mainFrame, proxy ->
            if (foreground && mainFrame && source.toString().trimEnd('/') == ORIGIN && isLocal(Uri.parse(web.url ?: ""))) {
                val request = try { JSONObject(message.data ?: "") } catch (_: org.json.JSONException) { return@addWebMessageListener }
                val id = request.opt("id") as? String ?: return@addWebMessageListener
                if (id.isEmpty()) return@addWebMessageListener
                val command = request.optJSONObject("command") ?: return@addWebMessageListener
                reply = proxy
                worker.execute {
                    if (destroyed) {
                        proxy.postMessage(JSONObject().put("type", "response").put("id", id).put("ok", false)
                            .put("error", JSONObject().put("code", "internal")).toString())
                    } else if (startError == null) {
                        core.dispatch(id, command.toString())
                    } else {
                        core.deliver(JSONObject().put("type", "response").put("id", id).put("ok", false)
                            .put("error", JSONObject().put("code", "internal")).toString())
                    }
                }
            }
        }
        web.loadUrl("$ORIGIN/assets/index.html")
    }

    override fun onResume() {
        super.onResume()
        foreground = true
        if (::web.isInitialized) web.onResume()
    }

    override fun onPause() {
        foreground = false
        if (::web.isInitialized) web.onPause()
        if (::core.isInitialized) worker.execute {
            if (startError == null) core.dispatch("android-background", "{\"command\":\"vault_lock\"}")
            else core.deliver(JSONObject().put("type", "response").put("id", "android-background").put("ok", false)
                .put("error", JSONObject().put("code", "internal")).toString())
        }
        super.onPause()
    }

    override fun onDestroy() {
        destroyed = true
        foreground = false
        reply = null
        if (::web.isInitialized) {
            WebViewCompat.removeWebMessageListener(web, "lockraAndroid")
            web.destroy()
        }
        if (::core.isInitialized) worker.execute { core.stop() }
        worker.shutdown()
        super.onDestroy()
    }

    private fun isLocal(uri: Uri): Boolean = uri.scheme == "https" &&
        uri.host == "appassets.androidplatform.net" && uri.port == -1 &&
        uri.path?.startsWith("/assets/") == true

    companion object {
        private const val ORIGIN = "https://appassets.androidplatform.net"
    }
}
