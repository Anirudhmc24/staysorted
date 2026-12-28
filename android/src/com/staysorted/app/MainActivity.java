package com.staysorted.app;
import android.app.*; import android.content.*; import android.graphics.*; import android.graphics.drawable.*; import android.net.*; import android.os.*; import android.text.InputType; import android.view.*; import android.webkit.*; import android.widget.*;

public class MainActivity extends Activity {
  static final int INK = 0xff12302f, SOFT = 0xff4b6664, TEAL = 0xff0a6360, WALL = 0xffe9f2f0, PICK = 7;
  SharedPreferences store; WebView web; String host, waiting; ValueCallback<Uri[]> picking; int round = 0; final Handler ui = new Handler(Looper.getMainLooper());

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); store = getSharedPreferences("pg", MODE_PRIVATE); host = store.getString("host", null); waiting = shared(getIntent());
    connect(host);
  }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); String p = shared(i); if (p == null) return; if (host != null && web != null) openPage(p); else { waiting = p; connect(host); } }
  String shared(Intent i) { return i != null && Intent.ACTION_SEND.equals(i.getAction()) ? Finder.path(i.getStringExtra(Intent.EXTRA_TEXT)) : null; }

  /** Tries the last address first, then looks around the Wi-Fi. */
  void connect(final String first) {
    final int me = ++round; searching(); preferWifi(first);
    new Thread(new Runnable() { public void run() {
      String f = first != null && Finder.answers(first, 3000) ? first : Finder.search(Finder.subnets(), Finder.PORT); final String found = f;
      ui.post(new Runnable() { public void run() { if (me != round || isFinishing()) return; if (found == null) notFound(); else ready(found); } });
    } }).start();
  }
  /** On a Wi-Fi without internet, Android sends apps to mobile data, where the computer cannot be reached. This keeps the app on the Wi-Fi. */
  void preferWifi(String to) {
    try { ConnectivityManager c = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE); Network wifi = null;
      if (to == null || to.startsWith("http://")) for (Network n : c.getAllNetworks()) { NetworkCapabilities k = c.getNetworkCapabilities(n); if (k != null && (k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || k.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) && !k.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) { wifi = n; break; } }
      c.bindProcessToNetwork(wifi);
    } catch (RuntimeException ignored) {}
  }
  void ready(String h) {
    host = h; store.edit().putString("host", h).apply();
    if (waiting != null) { String p = waiting; waiting = null; openPage(p); return; }
    String last = store.getString("page", null); if (last != null) openPage(last); else choose();
  }

  // Native screens
  int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }
  LinearLayout screen(String title, String text) {
    closeWeb(); ScrollView s = new ScrollView(this); s.setFillViewport(true); s.setBackgroundColor(WALL); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setPadding(dp(24), dp(72), dp(24), dp(32)); s.addView(l);
    TextView t = label(l, title, 28, INK); t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL)); label(l, text, 17, SOFT).setPadding(0, dp(10), 0, dp(20)); setContentView(s); return l;
  }
  TextView label(LinearLayout l, String s, int size, int color) { TextView t = new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(color); t.setLineSpacing(0, 1.15f); l.addView(t, new LinearLayout.LayoutParams(-1, -2)); return t; }
  Button button(LinearLayout l, String s, boolean main, View.OnClickListener go) {
    Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextSize(17); b.setTextColor(main ? Color.WHITE : TEAL); b.setStateListAnimator(null); GradientDrawable g = new GradientDrawable(); g.setColor(main ? TEAL : Color.WHITE); g.setCornerRadius(dp(8)); g.setStroke(dp(1.5f), TEAL);
    b.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(main ? 0x33ffffff : 0x330a6360), g, null)); b.setOnClickListener(go); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(54)); p.topMargin = dp(12); l.addView(b, p); return b;
  }
  void searching() { LinearLayout l = screen("Looking for StaySorted", "Searching this Wi-Fi for the computer that runs it. This can take up to 20 seconds."); ProgressBar p = new ProgressBar(this); l.addView(p, new LinearLayout.LayoutParams(dp(48), dp(48))); button(l, "Type the address instead", false, new View.OnClickListener() { public void onClick(View v) { round++; typeAddress(); } }); }
  void notFound() {
    LinearLayout l = screen("StaySorted was not found", "Check that:\n\n\u2022 this phone is on the same Wi-Fi as the computer\n\u2022 StaySorted is running on the computer\n\u2022 the computer's firewall allows it on private networks\n\nSome guest Wi-Fi stops devices from seeing each other. If so, use the main Wi-Fi or a phone hotspot.");
    button(l, "Search again", true, new View.OnClickListener() { public void onClick(View v) { connect(host); } }); button(l, "Type the address", false, new View.OnClickListener() { public void onClick(View v) { typeAddress(); } });
  }
  void typeAddress() { ask("Address", "It is shown on the computer, like 192.168.1.5:3000", host == null ? "" : host.replaceFirst("^http://", ""), "Connect", new Typed() { public boolean use(String s) { String a = Finder.address(s); if (a == null) return false; connect(a); return true; } }, true); }
  void choose() {
    LinearLayout l = screen("StaySorted", "Connected to " + host.replaceFirst("^https?://", "") + ". Who is using this phone?");
    button(l, "Owner or manager", true, new View.OnClickListener() { public void onClick(View v) { openPage("/"); } }); button(l, "Guest with a link", true, new View.OnClickListener() { public void onClick(View v) { pasteLink(); } }); button(l, "Worker tablet", true, new View.OnClickListener() { public void onClick(View v) { openPage("/tablet"); } });
    button(l, "Use a different address", false, new View.OnClickListener() { public void onClick(View v) { typeAddress(); } });
  }
  void pasteLink() { String clip = ""; try { ClipData c = ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).getPrimaryClip(); if (c != null && c.getItemCount() > 0) { String s = String.valueOf(c.getItemAt(0).coerceToText(this)); if (Finder.path(s) != null) clip = s; } } catch (Exception ignored) {}
    ask("Your guest or join link", "Copy the WhatsApp message from your manager and paste it here.", clip, "Open", new Typed() { public boolean use(String s) { String p = Finder.path(s); if (p == null) return false; openPage(p); return true; } }, false); }
  interface Typed { boolean use(String s); }
  void ask(String title, String help, String value, String ok, final Typed then, boolean back) {
    LinearLayout l = screen(title, help); final EditText e = new EditText(this); e.setText(value); e.setTextSize(18); e.setTextColor(INK); e.setBackgroundTintList(android.content.res.ColorStateList.valueOf(TEAL)); e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); l.addView(e, new LinearLayout.LayoutParams(-1, -2)); final TextView bad = label(l, "", 16, 0xffb0231c);
    button(l, ok, true, new View.OnClickListener() { public void onClick(View v) { if (!then.use(e.getText().toString())) bad.setText("That does not look right. Check it and try again."); } });
    button(l, "Back", false, new View.OnClickListener() { public void onClick(View v) { if (host == null) connect(null); else choose(); } });
  }

  // The app itself
  void closeWeb() { if (web != null) { web.stopLoading(); web.destroy(); web = null; } }
  void openPage(String path) {
    closeWeb(); web = new WebView(this); web.setBackgroundColor(WALL); WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setTextZoom(100);
    s.setUserAgentString(s.getUserAgentString() + " StaySortedApp/1"); CookieManager.getInstance().setAcceptCookie(true);
    web.setWebViewClient(new WebViewClient() {
      @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
        if (url.startsWith(host + "/") || url.equals(host)) return false;
        String p = Finder.path(url); if (p != null && url.matches("https?://(\\d+\\.){3}\\d+[:/].*")) { v.loadUrl(host + p); return true; } // a link made before the computer's address changed
        if (url.matches("(?i)(https?|tel|mailto|whatsapp|upi):.*")) try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, "No app on this phone can open that.", Toast.LENGTH_LONG).show(); }
        return true;
      }
      @Override public void onPageFinished(WebView v, String url) { CookieManager.getInstance().flush(); if (!url.startsWith(host)) return; String p = url.substring(host.length()); String keep = p.startsWith("/g/") ? p.replaceFirst("[?#].*", "") : p.startsWith("/tablet") ? "/tablet" : p.startsWith("/join/") || p.startsWith("/feedback/") || p.startsWith("/login") ? null : "/"; if (keep != null) store.edit().putString("page", keep).apply(); }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) ui.post(new Runnable() { public void run() { connect(host); } }); }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) { if (picking != null) picking.onReceiveValue(null); picking = done; Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "application/pdf" }); try { startActivityForResult(Intent.createChooser(i, "Choose a photo or PDF"), PICK); return true; } catch (ActivityNotFoundException e) { picking = null; return false; } }
    });
    setContentView(web); web.loadUrl(host + path);
  }
  @Override protected void onActivityResult(int code, int result, Intent d) { super.onActivityResult(code, result, d); if (code == PICK && picking != null) { picking.onReceiveValue(result == RESULT_OK && d != null && d.getData() != null ? new Uri[] { d.getData() } : null); picking = null; } }
  @Override public void onBackPressed() {
    if (web == null) { super.onBackPressed(); return; } if (web.canGoBack()) { web.goBack(); return; }
    new AlertDialog.Builder(this).setItems(new CharSequence[] { "Close the app", "Switch user or address", "Stay here" }, new DialogInterface.OnClickListener() { public void onClick(DialogInterface x, int i) { if (i == 0) finish(); else if (i == 1) { store.edit().remove("page").apply(); choose(); } } }).show();
  }
  @Override protected void onDestroy() { round++; closeWeb(); super.onDestroy(); }
}
