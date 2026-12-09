package com.github.wintersteve25.myelin

import android.os.Bundle
import android.view.MotionEvent
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  // WebView scales every font by the system font-size setting, so page frame text wrapped
  // differently than on other devices and anchored ink drifted off its words.
  override fun onWebViewCreate(webView: WebView) {
    webView.settings.textZoom = 100
  }

  // Contact arrives through dispatchTouchEvent, hover through dispatchGenericMotionEvent; both are
  // corrected before the WebView sees them. See StylusEventRewriter.
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    val corrected = StylusEventRewriter.forWebView(event) ?: return true
    return super.dispatchTouchEvent(corrected)
  }

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
    val corrected = StylusEventRewriter.forWebView(event) ?: return true
    return super.dispatchGenericMotionEvent(corrected)
  }
}
