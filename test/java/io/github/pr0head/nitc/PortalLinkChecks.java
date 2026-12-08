package io.github.pr0head.nitc;

public class PortalLinkChecks {
    private static final String ID = "fda12da4-96c6-4ca6-ab2b-47e61877bfea";
    private static final String URL = "https://netgress.ru/portal/" + ID;

    public static void main(String[] args) {
        for (String suffix : new String[]{"", "/", "?from=chat", "#photo", "/?from=chat#photo"}) {
            expect(ID, URL + suffix);
        }
        expect(ID, "https://netgress.ru:443/portal/" + ID);
        expect(ID, "HTTPS://NETGRESS.RU/portal/" + ID);
        expect(ID, URL.replace("/portal/", "/PORTAL/"));
        String mixedId = "FDA12dA4-96C6-4cA6-aB2b-47e61877BfEa";
        expect(mixedId, "https://netgress.ru/PoRtAl/" + mixedId);
        expect(ID, URL.replace("/fda", "/%66da"));
        for (String url : new String[]{
            null, "", "not a url", URL + "/extra", URL.replace("/portal/", "/agent/"),
            URL.replace(ID, "invalid"), URL.replace(ID, "../" + ID), URL.replace(ID, ""),
            URL.replace(ID, ID + "%2Fextra"), URL.replace(ID, "%"),
            URL.replace("https:", "http:"), URL.replace("https:", "javascript:"),
            URL.replace("netgress.ru", "netgress.ru.example"), URL.replace("netgress.ru", "www.netgress.ru"),
            URL.replace("netgress.ru", "user@netgress.ru"), URL.replace("netgress.ru", "netgress.ru:8443"),
            "https://example.invalid/portal/" + ID,
        }) {
            expect(null, url);
        }
        System.out.println("Portal link checks passed");
    }

    private static void expect(String expected, String url) {
        String actual = PortalLink.portalId(url);
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError("Unexpected portal ID for " + url + ": " + actual);
        }
    }
}
