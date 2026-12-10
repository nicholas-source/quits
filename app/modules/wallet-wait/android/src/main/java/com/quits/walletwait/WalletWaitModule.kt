package com.quits.walletwait

import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Keeps Quits running while a wallet is in front. Some Android skins (HyperOS on a Redmi Note 11)
 * freeze a background app within seconds, so the wallet's answer sat unread for 40 s and the
 * wallet had moved on before Quits sent the transaction. A foreground service is the one state
 * those skins leave running.
 */
class WalletWaitModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WalletWait")

    Function("begin") {
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, WalletWaitService::class.java)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
        else context.startService(intent)
        true
      } catch (e: Exception) {
        // Starting from the background is refused on Android 12+; the wallet flow goes on without it.
        false
      }
    }

    Function("end") {
      val context = appContext.reactContext ?: return@Function null
      context.stopService(Intent(context, WalletWaitService::class.java))
      null
    }
  }
}
