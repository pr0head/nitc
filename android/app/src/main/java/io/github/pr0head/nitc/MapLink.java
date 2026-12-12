package io.github.pr0head.nitc;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class MapLink {
    private static final Pattern PORTAL = Pattern.compile(
        "/portal/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/?",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern AGENT = Pattern.compile("/agent/([^/]+)/?", Pattern.CASE_INSENSITIVE);

    private static URI parse(String value) {
        if (value == null) return null;
        try {
            URI url = new URI(value);
            if (!"https".equalsIgnoreCase(url.getScheme()) || url.getHost() == null || url.getRawUserInfo() != null
                || (url.getPort() != -1 && url.getPort() != 443)) return null;
            return url;
        } catch (URISyntaxException e) {
            return null;
        }
    }

    static boolean isNetgressPortal(String value) {
        URI url = parse(value);
        return url != null && "netgress.ru".equalsIgnoreCase(url.getHost()) && PORTAL.matcher(url.getPath()).matches();
    }

    static String fragment(String value) {
        URI url = parse(value);
        if (url == null) return null;
        String host = url.getHost(), path = url.getPath();
        if ("netgress.ru".equalsIgnoreCase(host)) {
            Matcher portal = PORTAL.matcher(path);
            if (portal.matches()) return "p=" + portal.group(1);
            // Keep the nickname encoded until the map reads it. A literal '&'
            // belongs to the path segment but would start another map parameter.
            Matcher agent = AGENT.matcher(url.getRawPath());
            return agent.matches() ? "agent=" + agent.group(1).replace("&", "%26") : null;
        }
        if (("pr0head.github.io".equalsIgnoreCase(host) || "pr0head.gitverse.site".equalsIgnoreCase(host))
            && ("/nitc".equals(path) || "/nitc/".equals(path) || "/nitc/index.html".equals(path))) {
            return url.getRawFragment();
        }
        return null;
    }
}
