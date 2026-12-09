package io.github.pr0head.nitc;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class PortalLink {
    private static final Pattern PATH = Pattern.compile(
        "/portal/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/?",
        Pattern.CASE_INSENSITIVE);

    static String fragment(String value) {
        if (value == null) return null;
        try {
            URI url = new URI(value);
            if (!"https".equalsIgnoreCase(url.getScheme()) || url.getRawUserInfo() != null
                || (url.getPort() != -1 && url.getPort() != 443)) return null;
            String host = url.getHost(), path = url.getPath();
            if ("netgress.ru".equalsIgnoreCase(host)) {
                Matcher portal = PATH.matcher(path == null ? "" : path);
                return portal.matches() ? "p=" + portal.group(1) : null;
            }
            if (("pr0head.github.io".equalsIgnoreCase(host) || "pr0head.gitverse.site".equalsIgnoreCase(host))
                && ("/nitc".equals(path) || "/nitc/".equals(path) || "/nitc/index.html".equals(path))) {
                return url.getRawFragment();
            }
            return null;
        } catch (URISyntaxException e) {
            return null;
        }
    }
}
