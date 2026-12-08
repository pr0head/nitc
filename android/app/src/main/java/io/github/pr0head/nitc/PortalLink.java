package io.github.pr0head.nitc;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class PortalLink {
    private static final Pattern PATH = Pattern.compile(
        "/portal/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/?",
        Pattern.CASE_INSENSITIVE);

    static String portalId(String value) {
        if (value == null) return null;
        try {
            URI url = new URI(value);
            if (!"https".equalsIgnoreCase(url.getScheme()) || !"netgress.ru".equalsIgnoreCase(url.getHost())
                || url.getRawUserInfo() != null || (url.getPort() != -1 && url.getPort() != 443)) return null;
            Matcher path = PATH.matcher(url.getPath() == null ? "" : url.getPath());
            return path.matches() ? path.group(1) : null;
        } catch (URISyntaxException e) {
            return null;
        }
    }
}
