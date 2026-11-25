package dev.lockra.mobile

import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var core: NativeCore
    private lateinit var web: WebView
    @Volatile private var reply: JavaScriptReplyProxy? = null
    @Volatile private var startError: String? = null
    @Volatile private var destroyed = false
    @Volatile private var foreground = false
    /** What the system file pickers answer: the webview's request waits on it (main thread only). */
    private data class SyncRequest(val id: String, val kind: String, val bytes: ByteArray? = null)
    private var pendingSync: SyncRequest? = null
    private lateinit var openSyncFile: ActivityResultLauncher<Array<String>>
    private lateinit var saveSyncFile: ActivityResultLauncher<String>

    override fun onCreate(savedInstanceState: Bundle?) {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        openSyncFile = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            val pending = pendingSync ?: return@registerForActivityResult
            pendingSync = null
            if (uri == null) { cancelSync(pending); return@registerForActivityResult }
            worker.execute {
                try {
                    val encoded = Base64.encodeToString(readSync(uri), Base64.NO_WRAP)
                    val name = syncNameOf(uri)
                    val answer = JSONObject(
                        if (pending.kind == "syncImportFile") core.syncImportFile(name, encoded)
                        else core.syncChooseFile(name, encoded),
                    )
                    finishSync(pending.id, answer)
                } catch (_: Exception) {
                    answerSyncError(pending.id, "io_failed")
                }
            }
        }
        saveSyncFile = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
            val pending = pendingSync ?: return@registerForActivityResult
            pendingSync = null
            if (uri == null) { cancelSync(pending); return@registerForActivityResult }
            worker.execute {
                try {
                    val bytes = Base64.decode(pending.bytes ?: ByteArray(0), Base64.NO_WRAP)
                    val output = contentResolver.openOutputStream(uri, "wt") ?: throw IOException("$uri cannot be written")
                    output.use { it.write(bytes) }
                    answerSync(pending.id, syncNameOf(uri))
                } catch (_: Exception) {
                    answerSyncError(pending.id, "io_failed")
                }
            }
        }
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
                reply = proxy
                val native = request.optString("native")
                if (native.isNotEmpty()) {
                    handleSync(native, id)
                    return@addWebMessageListener
                }
                val command = request.optJSONObject("command") ?: return@addWebMessageListener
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

    /** A picker or the space's file: the activity answers, with the webview's response envelope. */
    private fun handleSync(kind: String, id: String) {
        if (startError != null) {
            answerSyncError(id, "internal")
            return
        }
        when (kind) {
            "syncPickFile", "syncImportFile" -> {
                pendingSync = SyncRequest(id, kind)
                openSyncFile.launch(arrayOf("*/*"))
            }
            "syncExportFile" -> worker.execute {
                try {
                    val answer = JSONObject(core.syncExportFile())
                    if (!answer.optBoolean("ok")) {
                        finishSync(id, answer)
                        return@execute
                    }
                    val bytes = Base64.decode(answer.optString("value"), Base64.NO_WRAP)
                    runOnUiThread {
                        pendingSync = SyncRequest(id, kind, bytes)
                        saveSyncFile.launch(SYNC_FILE_NAME)
                    }
                } catch (_: Exception) {
                    answerSyncError(id, "internal")
                }
            }
            else -> answerSyncError(id, "feature_unavailable")
        }
    }

    private fun finishSync(id: String, answer: JSONObject) {
        if (answer.optBoolean("ok")) answerSync(id, answer.opt("value"))
        else answerSyncError(id, answer.optJSONObject("error")?.optString("code") ?: "internal")
    }

    /** Left the picker: a pick or an export has no file, an import did nothing. */
    private fun cancelSync(pending: SyncRequest) {
        if (pending.kind == "syncImportFile") answerSync(pending.id, false) else answerSync(pending.id, null)
    }

    private fun answerSync(id: String, value: Any?) {
        val message = JSONObject().put("type", "response").put("id", id).put("ok", true)
        message.put("value", value ?: JSONObject.NULL)
        reply?.postMessage(message.toString())
    }

    private fun answerSyncError(id: String, code: String) {
        reply?.postMessage(
            JSONObject().put("type", "response").put("id", id).put("ok", false)
                .put("error", JSONObject().put("code", code)).toString(),
        )
    }

    private fun syncNameOf(uri: Uri): String =
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        } ?: uri.lastPathSegment ?: SYNC_FILE_NAME

    /** One byte past the limit is enough for the core to tell the file is too large. */
    private fun readSync(uri: Uri): ByteArray {
        val input = contentResolver.openInputStream(uri) ?: throw IOException("$uri cannot be opened")
        return input.use { stream ->
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(64 * 1024)
            var total = 0L
            val count = MAX_SYNC_BYTES + 1
            while (total < count) {
                val n = stream.read(buffer, 0, minOf(buffer.size.toLong(), count - total).toInt())
                if (n < 0) break
                out.write(buffer, 0, n)
                total += n
            }
            out.toByteArray()
        }
    }

    private fun isLocal(uri: Uri): Boolean = uri.scheme == "https" &&
        uri.host == "appassets.androidplatform.net" && uri.port == -1 &&
        uri.path?.startsWith("/assets/") == true

    companion object {
        private const val ORIGIN = "https://appassets.androidplatform.net"
        private const val SYNC_FILE_NAME = "lockra-sync.lockrasync"
        private const val MAX_SYNC_BYTES = 64L * 1024 * 1024
    }
}
