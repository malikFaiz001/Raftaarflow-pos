package com.bitneka.raftaarflow

import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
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
}
