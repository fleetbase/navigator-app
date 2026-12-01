package io.fleetbase.navigator.push

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/**
 * `NavigatorPushActions`: the app tells the native side the words for the
 * notification buttons in the driver's language, so a push that arrives while the
 * app is closed still shows them. A classic module, loaded by the New
 * Architecture's interop layer.
 */
class NavigatorPushActionsModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName(): String = NAME

    companion object {
        const val NAME = "NavigatorPushActions"
    }

    @ReactMethod
    fun setLabels(labels: ReadableMap) {
        val map = mutableMapOf<String, String>()
        val iterator = labels.keySetIterator()
        while (iterator.hasNextKey()) {
            val key = iterator.nextKey()
            labels.getString(key)?.let { map[key] = it }
        }
        PushActions.saveLabels(context.applicationContext, map)
        PushActions.ensureChannel(context.applicationContext)
    }
}

class NavigatorPushActionsPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
        if (name == NavigatorPushActionsModule.NAME) NavigatorPushActionsModule(reactContext) else null

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {
        mapOf(
            NavigatorPushActionsModule.NAME to ReactModuleInfo(
                NavigatorPushActionsModule.NAME,
                NavigatorPushActionsModule::class.java.name,
                false, // canOverrideExistingModule
                false, // needsEagerInit
                false, // isCxxModule
                false, // isTurboModule
            )
        )
    }
}
