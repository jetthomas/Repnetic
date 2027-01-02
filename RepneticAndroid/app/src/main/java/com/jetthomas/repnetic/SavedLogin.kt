package com.jetthomas.repnetic

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// The "Stay logged in" token, encrypted with a key that can't leave the phone (Android Keystore)
class SavedLogin(context: Context, private val name: String = "refresh") {
    private val prefs = context.getSharedPreferences("login", Context.MODE_PRIVATE)

    suspend fun read(): String? = withContext(Dispatchers.IO) {
        val sealed = prefs.getString(name, null)?.let { Base64.decode(it, Base64.NO_WRAP) }
        if (sealed == null) null else orNull {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV_BYTES))
            cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES).decodeToString()
        }
    }

    // null forgets it
    suspend fun save(token: String?) = withContext(Dispatchers.IO) {
        val sealed = token?.let {
            orNull {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.ENCRYPT_MODE, key())
                cipher.iv + cipher.doFinal(it.toByteArray())
            }
        }
        prefs.edit { putString(name, sealed?.let { Base64.encodeToString(it, Base64.NO_WRAP) }) }
    }

    // null when the phone's key store fails or has lost the key: they log in again next time
    private fun <T> orNull(work: () -> T): T? = try {
        work()
    } catch (_: GeneralSecurityException) {
        null
    } catch (_: ProviderException) {
        null
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey("login", null) as? SecretKey)?.let { return it }
        val use = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder("login", use)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
            generateKey()
        }
    }

    private companion object {
        const val IV_BYTES = 12
    }
}
