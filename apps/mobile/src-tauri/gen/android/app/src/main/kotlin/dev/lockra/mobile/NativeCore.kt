package dev.lockra.mobile

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import androidx.annotation.Keep
import java.util.concurrent.FutureTask

@Keep
class NativeCore(context: Context, private val receiver: (String) -> Unit) {
    private val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    private val main = Handler(Looper.getMainLooper())

    external fun start(dataDir: String, configDir: String, version: String): String
    external fun dispatch(requestId: String, commandJson: String)
    external fun stop()

    /** The picked sync file's bytes, Base64, handed to the core; answers the JSON the core gave. */
    external fun syncChooseFile(name: String, data: String): String
    /** The space's manual sync file, Base64 in `{"ok":true,"value":…}`. */
    external fun syncExportFile(): String
    external fun syncImportFile(name: String, data: String): String

    fun deliver(message: String) { main.post { receiver(message) } }

    fun clipboardSet(text: String) = onMain {
        val clip = ClipData.newPlainText("Lockra", text)
        clip.description.extras = PersistableBundle().apply {
            putBoolean(if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE", true)
        }
        clipboard.setPrimaryClip(clip)
    }

    fun clipboardText(): String? = onMain {
        val clip = clipboard.primaryClip
        if (clip == null || clip.itemCount != 1) null else clip.getItemAt(0).text?.toString()
    }

    fun clipboardClear(expected: String): Boolean = onMain {
        val clip = clipboard.primaryClip
        val matches = clip != null && clip.itemCount == 1 && clip.getItemAt(0).text?.toString() == expected
        if (matches) {
            if (Build.VERSION.SDK_INT >= 28) clipboard.clearPrimaryClip()
            else clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
        }
        matches
    }

    private fun <T> onMain(action: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return action()
        val task = FutureTask(action)
        main.post(task)
        return task.get()
    }

    companion object {
        init { System.loadLibrary("lockra_android_core") }
    }
}
