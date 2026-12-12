package io.github.pr0head.nitc;

public class MapLinkChecks {
    private static final String ID = "fda12da4-96c6-4ca6-ab2b-47e61877bfea";
    private static final String URL = "https://netgress.ru/portal/" + ID;
    private static final String AGENT = "https://netgress.ru/agent/ExampleAgent";
    private static final String TARGET = "p=" + ID;

    public static void main(String[] args) {
        for (String suffix : new String[]{"", "/", "?from=chat", "#photo", "/?from=chat#photo"}) {
            expect(TARGET, URL + suffix);
            expect("agent=ExampleAgent", AGENT + suffix);
            if (!MapLink.isNetgressPortal(URL + suffix) || MapLink.isNetgressPortal(AGENT + suffix)) {
                throw new AssertionError("Only portal links should be sent directly to the game");
            }
        }
        expect("agent=" + ID, URL.replace("/portal/", "/agent/"));
        expect("agent=%D0%AF%20+%23%26p=1", AGENT.replace("ExampleAgent", "%D0%AF%20+%23&p=1"));
        expect(TARGET, "https://netgress.ru:443/portal/" + ID);
        expect(TARGET, "HTTPS://NETGRESS.RU/portal/" + ID);
        expect(TARGET, URL.replace("/portal/", "/PORTAL/"));
        String mixedId = "FDA12dA4-96C6-4cA6-aB2b-47e61877BfEa";
        expect("p=" + mixedId, "https://netgress.ru/PoRtAl/" + mixedId);
        expect(TARGET, URL.replace("/fda", "/%66da"));
        for (String host : new String[]{"pr0head.github.io", "pr0head.gitverse.site"}) {
            String root = "https://" + host;
            if (MapLink.isNetgressPortal(root + "/nitc/#" + TARGET)) throw new AssertionError(host);
            expect(TARGET, root + "/nitc/#" + TARGET);
            expect(TARGET, root + "/nitc#" + TARGET);
            expect(TARGET, root + "/nitc/index.html?mirror=1#" + TARGET);
            expect("agent=ExampleAgent", root + "/nitc/#agent=ExampleAgent");
            String coordinates = TARGET + ",55.75,37.62";
            expect(coordinates, root + "/nitc/#" + coordinates);
            expect("ll=55.75,37.62&z=17", root + "/nitc/#ll=55.75,37.62&z=17");
            String encoded = TARGET.replace("fda", "%66da");
            expect(encoded, root + "/nitc/#" + encoded);
            expect(null, root + "/other/#" + TARGET);
            expect(null, root + "/nitc-extra/#" + TARGET);
            expect(null, "https://" + host + ".example/nitc/#" + TARGET);
            expect(null, "https://user@" + host + "/nitc/#" + TARGET);
            expect(null, "http://" + host + "/nitc/#" + TARGET);
        }
        for (String url : new String[]{
            null, "", "not a url", URL + "/extra", URL.replace("/portal/", "/other/"),
            AGENT + "/extra", AGENT.replace("ExampleAgent", ""), AGENT.replace("ExampleAgent", "%"),
            AGENT.replace("https:", "http:"), AGENT.replace("netgress.ru", "netgress.ru.example"),
            AGENT.replace("netgress.ru", "user@netgress.ru"), AGENT.replace("netgress.ru", "netgress.ru:8443"),
            URL.replace(ID, "invalid"), URL.replace(ID, "../" + ID), URL.replace(ID, ""),
            URL.replace(ID, ID + "%2Fextra"), URL.replace(ID, "%"),
            URL.replace("https:", "http:"), URL.replace("https:", "javascript:"),
            URL.replace("netgress.ru", "netgress.ru.example"), URL.replace("netgress.ru", "www.netgress.ru"),
            URL.replace("netgress.ru", "user@netgress.ru"), URL.replace("netgress.ru", "netgress.ru:8443"),
            "https://example.invalid/portal/" + ID,
        }) {
            expect(null, url);
            if (MapLink.isNetgressPortal(url)) throw new AssertionError(url);
        }
        System.out.println("Map link checks passed");
    }

    private static void expect(String expected, String url) {
        String actual = MapLink.fragment(url);
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError("Unexpected map fragment for " + url + ": " + actual);
        }
    }
}
