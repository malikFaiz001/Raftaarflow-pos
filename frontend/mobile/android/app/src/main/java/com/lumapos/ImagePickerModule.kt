package com.lumapos

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import java.io.File
import java.io.FileOutputStream

/**
 * Native Android Image Picker module for Raftar Flow POS.
 * Launches Android system document/image picker without external third-party dependencies.
 */
class ImagePickerModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var pickerPromise: Promise? = null
    private val PICK_IMAGE_REQUEST = 9182

    private val activityEventListener: ActivityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(
            activity: Activity,
            requestCode: Int,
            resultCode: Int,
            data: Intent?
        ) {
            if (requestCode == PICK_IMAGE_REQUEST) {
                if (resultCode == Activity.RESULT_OK && data?.data != null) {
                    val uri: Uri = data.data!!
                    try {
                        val resolver = reactApplicationContext.contentResolver
                        var fileName = "selected_image.jpg"
                        var fileSize = 0L

                        resolver.query(uri, null, null, null, null)?.use { cursor ->
                            val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                            if (cursor.moveToFirst()) {
                                if (nameIndex != -1) {
                                    val name = cursor.getString(nameIndex)
                                    if (!name.isNullOrBlank()) fileName = name
                                }
                                if (sizeIndex != -1) {
                                    fileSize = cursor.getLong(sizeIndex)
                                }
                            }
                        }

                        val mimeType = resolver.getType(uri) ?: "image/jpeg"

                        // Copy to app's cache directory so it can be reliably accessed by React Native Image
                        val extension = getExtension(fileName)
                        val cacheFile = File(
                            reactApplicationContext.cacheDir,
                            "picked_logo_${System.currentTimeMillis()}.$extension"
                        )
                        resolver.openInputStream(uri)?.use { input ->
                            FileOutputStream(cacheFile).use { output ->
                                input.copyTo(output)
                            }
                        }

                        val actualSize = if (fileSize > 0) fileSize else cacheFile.length()

                        val result: WritableMap = Arguments.createMap().apply {
                            putBoolean("didCancel", false)
                            putString("uri", "file://${cacheFile.absolutePath}")
                            putString("fileName", fileName)
                            putString("type", mimeType)
                            putDouble("fileSize", actualSize.toDouble())
                        }
                        pickerPromise?.resolve(result)
                    } catch (e: Exception) {
                        pickerPromise?.reject(
                            "PICKER_ERROR",
                            e.message ?: "Failed to read selected image",
                            e
                        )
                    }
                } else {
                    // User cancelled the selection
                    val result: WritableMap = Arguments.createMap().apply {
                        putBoolean("didCancel", true)
                    }
                    pickerPromise?.resolve(result)
                }
                pickerPromise = null
            }
        }
    }

    init {
        reactContext.addActivityEventListener(activityEventListener)
    }

    override fun getName(): String = "NativeImagePicker"

    @ReactMethod
    fun pickImage(promise: Promise) {
        val currentActivity = reactApplicationContext.currentActivity
        if (currentActivity == null) {
            promise.reject("NO_ACTIVITY", "Cannot open image picker without an active Activity")
            return
        }

        pickerPromise = promise

        try {
            val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                type = "image/*"
                addCategory(Intent.CATEGORY_OPENABLE)
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/jpeg", "image/png", "image/webp"))
            }
            currentActivity.startActivityForResult(
                Intent.createChooser(intent, "Select Image"),
                PICK_IMAGE_REQUEST
            )
        } catch (e: Exception) {
            pickerPromise?.reject("LAUNCH_FAILED", e.message ?: "Failed to launch image picker", e)
            pickerPromise = null
        }
    }

    private fun getExtension(fileName: String): String {
        val i = fileName.lastIndexOf('.')
        return if (i > 0) fileName.substring(i + 1).lowercase() else "jpg"
    }
}
