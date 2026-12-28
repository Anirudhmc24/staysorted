package com.staysorted.app;
import java.io.*; import java.net.*; import java.util.*; import java.util.concurrent.*; import java.util.regex.*;
/** Finds the computer running StaySorted on the same Wi-Fi, and reads links. No Android classes, so it can be tested anywhere. */
public final class Finder {
  public static final int PORT = 3000;
  public static List<String> subnets() {
    LinkedHashSet<String> out = new LinkedHashSet<String>();
    try { for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
      if (!n.isUp() || n.isLoopback()) continue;
      for (InetAddress a : Collections.list(n.getInetAddresses())) if (a instanceof Inet4Address && a.isSiteLocalAddress()) { String h = a.getHostAddress(); out.add(h.substring(0, h.lastIndexOf('.') + 1)); }
    } } catch (Exception ignored) {}
    return new ArrayList<String>(out);
  }
  /** True only if StaySorted itself answers, not just any device with this port open. */
  public static boolean answers(String base, int timeout) {
    HttpURLConnection c = null;
    try { c = (HttpURLConnection) new URL(base + "/api/hello").openConnection(Proxy.NO_PROXY); c.setConnectTimeout(timeout); c.setReadTimeout(Math.max(timeout, 4000)); c.setInstanceFollowRedirects(false);
      if (c.getResponseCode() != 200) return false; InputStream in = c.getInputStream(); byte[] b = new byte[200]; int n = in.read(b); return n > 0 && new String(b, 0, n, "UTF-8").contains("staysorted");
    } catch (Exception e) { return false; } finally { if (c != null) c.disconnect(); }
  }
  static boolean open(String host, int port, int timeout) { Socket s = new Socket(); try { s.connect(new InetSocketAddress(host, port), timeout); return true; } catch (Exception e) { return false; } finally { try { s.close(); } catch (Exception ignored) {} } }
  public static String search(List<String> nets, final int port) {
    ExecutorService pool = Executors.newFixedThreadPool(48); CompletionService<String> done = new ExecutorCompletionService<String>(pool); int n = 0;
    try {
      for (String net : nets) for (int i = 1; i < 255; i++) { final String h = net + i; n++; done.submit(new Callable<String>() { public String call() { String base = "http://" + h + ":" + port; return open(h, port, 700) && answers(base, 1500) ? base : null; } }); }
      for (int i = 0; i < n; i++) { Future<String> f = done.poll(20, TimeUnit.SECONDS); if (f == null) break; try { String r = f.get(); if (r != null) return r; } catch (ExecutionException ignored) {} }
    } catch (InterruptedException e) { Thread.currentThread().interrupt(); } finally { pool.shutdownNow(); }
    return null;
  }
  /** "192.168.1.5", "192.168.1.5:3000" or a full web address, as typed by a person. Null if it is not an address. */
  public static String address(String typed) {
    String s = typed.trim().replaceAll("\\s", ""); if (s.isEmpty()) return null;
    boolean bare = !s.matches("(?i)https?://.*"), ip = s.replaceFirst("(?i)^https?://", "").matches("\\d+\\.\\d+\\.\\d+\\.\\d+([:/].*)?");
    try { URL u = new URL(bare ? (ip ? "http://" : "https://") + s : s); if (!u.getHost().matches("[A-Za-z0-9.-]+") || !u.getHost().contains(".")) return null;
      int port = u.getPort() == -1 && ip ? PORT : u.getPort(); return u.getProtocol().toLowerCase(Locale.ROOT) + "://" + u.getHost() + (port == -1 ? "" : ":" + port);
    } catch (MalformedURLException e) { return null; }
  }
  /** Picks the page out of a guest, join or feedback link, even inside a longer message. */
  public static String path(String text) { Matcher m = Pattern.compile("/(g|join|feedback)/([\\w.-]+)").matcher(text == null ? "" : text); if (!m.find()) return null; String t = m.group(2); while (t.endsWith(".")) t = t.substring(0, t.length() - 1); return "/" + m.group(1) + "/" + t; }
}
