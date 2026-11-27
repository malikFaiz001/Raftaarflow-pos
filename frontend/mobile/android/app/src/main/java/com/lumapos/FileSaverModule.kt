package com.lumapos

import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.webkit.WebView
import android.webkit.WebViewClient
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream

class FileSaverModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName(): String = "FileSaver"

    @ReactMethod
    fun saveCsvToDownloads(filename: String, content: String, promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = reactApplicationContext.contentResolver
                val contentValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, filename)
                    put(MediaStore.MediaColumns.MIME_TYPE, "text/csv")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/RaftaarFlow")
                }
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, contentValues)
                    ?: throw Exception("Failed to create download entry in MediaStore")
                resolver.openOutputStream(uri)?.use { stream ->
                    stream.write(content.toByteArray(Charsets.UTF_8))
                }
                promise.resolve("Downloads/RaftaarFlow/$filename")
            } else {
                val downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val targetDir = File(downloadsDir, "RaftaarFlow").apply { if (!exists()) mkdirs() }
                val targetFile = File(targetDir, filename)
                FileOutputStream(targetFile).use { stream ->
                    stream.write(content.toByteArray(Charsets.UTF_8))
                }
                promise.resolve(targetFile.absolutePath)
            }
        } catch (e: Exception) {
            promise.reject("SAVE_FAILED", e.message ?: "Failed to save CSV file", e)
        }
    }

    @ReactMethod
    fun printHtmlReceipt(jobName: String, htmlContent: String, promise: Promise) {
        val activity: Activity? = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Cannot print without an active Activity")
            return
        }

        activity.runOnUiThread {
            try {
                val webView = WebView(activity)
                webView.settings.apply {
                    javaScriptEnabled = false
                    blockNetworkLoads = true
                    allowFileAccess = false
                    allowContentAccess = false
                }
                webView.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String) {
                        try {
                            val printManager = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager
                            if (printManager == null) {
                                promise.reject("NO_PRINT_SERVICE", "Print service unavailable on this device")
                                return
                            }
                            val printAdapter = webView.createPrintDocumentAdapter(jobName)
                            val attributes = PrintAttributes.Builder()
                                .setMediaSize(PrintAttributes.MediaSize.ISO_A7)
                                .build()
                            printManager.print(jobName, printAdapter, attributes)
                            promise.resolve("PRINT_DIALOG_OPENED")
                        } catch (e: Exception) {
                            promise.reject("PRINT_FAILED", e.message ?: "Failed to open print dialog", e)
                        }
                    }
                }
                webView.loadDataWithBaseURL(null, htmlContent, "text/html", "UTF-8", null)
            } catch (e: Exception) {
                promise.reject("PRINT_FAILED", e.message ?: "Failed to initialize WebView for printing", e)
            }
        }
    }
}
