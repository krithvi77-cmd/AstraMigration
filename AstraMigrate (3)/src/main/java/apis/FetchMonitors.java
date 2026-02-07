package apis;

import java.io.IOException;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
//import javax.servlet.ServletException;
//import javax.servlet.annotation.WebServlet;
//import javax.servlet.http.HttpServlet;
//import javax.servlet.http.HttpServletRequest;
//import javax.servlet.http.HttpServletResponse;
//import javax.servlet.http.HttpSession;

import framework.AuthService;
import framework.GenericClient;
import framework.MainEngine;
import jakarta.servlet.ServletException;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import net.minidev.json.JSONObject;
import net.minidev.json.parser.JSONParser;

@WebServlet("/FetchMonitors")
public class FetchMonitors extends HttpServlet {
    private static final long serialVersionUID = 1L;
    
    @Override
    protected void doOptions(HttpServletRequest req, HttpServletResponse resp) throws ServletException, IOException {
        resp.setHeader("Access-Control-Allow-Origin", "*");
        resp.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
        resp.setHeader("Access-Control-Allow-Headers", "Content-Type");
        resp.setStatus(HttpServletResponse.SC_OK);
    }

    protected void doPost(HttpServletRequest request, HttpServletResponse response) throws ServletException, IOException {

    	response.setHeader("Access-Control-Allow-Origin", "*");
        response.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type");
        
        response.setContentType("application/json");
        response.setCharacterEncoding("UTF-8");

        try {
            JSONObject input = parseRequest(request);
            String vendor = (String) input.get("vendor");
            
            System.out.println("DEBUG [FetchMonitors]: Processing request for vendor: " + vendor);
            
            HttpSession session = request.getSession();
            JSONObject s247 = (JSONObject) session.getAttribute("s247_creds");
            
            if (s247 == null) {
                System.out.println("DEBUG [FetchMonitors]: No Site24x7 session found - UNAUTHORIZED");
                response.setStatus(401);
                writeError(response, "Site24x7 session expired. Please re-authenticate.");
                return;
            }

            String mapXml = getServletContext().getRealPath("/WEB-INF/site24x7-mappings.xml");
            String normXml = getServletContext().getRealPath("/WEB-INF/normalization-rules.xml");

            String targetBaseUrl = (String) session.getAttribute("s247_base_url");
            String accountsUrl = (String) session.getAttribute("s247_accounts_url");

            System.out.println("DEBUG [FetchMonitors]: targetBaseUrl from session = " + targetBaseUrl);
            System.out.println("DEBUG [FetchMonitors]: accountsUrl from session = " + accountsUrl);

            if (targetBaseUrl == null || targetBaseUrl.isEmpty()) {
                targetBaseUrl = framework.XmlLoader.getSetting(mapXml, "base-url");
                System.out.println("DEBUG [FetchMonitors]: Using default targetBaseUrl from XML = " + targetBaseUrl);
            }
            
            if (accountsUrl == null || accountsUrl.isEmpty()) {
                accountsUrl = framework.XmlLoader.getSetting(mapXml, "accounts-url");
                System.out.println("DEBUG [FetchMonitors]: Using default accountsUrl from XML = " + accountsUrl);
            }

            // Always refresh token to avoid expiry issues
            String token;
            try {
                token = AuthService.getSite24x7AccessToken(
                    accountsUrl, 
                    (String)s247.get("client_id"), 
                    (String)s247.get("client_secret"), 
                    (String)s247.get("refresh_token")
                );
                session.setAttribute("s247_token", token);
                session.setAttribute("s247_token_expiry", System.currentTimeMillis() + (3600 * 1000));
                System.out.println("DEBUG [FetchMonitors]: Successfully obtained new Site24x7 token");
            } catch (Exception tokenEx) {
                System.err.println("ERROR [FetchMonitors]: Failed to get Site24x7 token: " + tokenEx.getMessage());
                response.setStatus(401);
                writeError(response, "Failed to authenticate with Site24x7. Please re-authenticate.");
                return;
            }

            Map<String, String> targetHeaders = new HashMap<>();
            targetHeaders.put("Authorization", token);
            
            org.json.JSONObject finalResponse = new org.json.JSONObject();

            // Pre-fetch Site24x7 lookup data (location profiles, notification profiles, user_groups)
            // Skip threshold_profiles as they require monitor type parameter
            List<String> endpoints = framework.XmlLoader.getLookupEndpoints(mapXml); 
            for (String endpoint : endpoints) {
                // Skip threshold_profiles endpoints - they will be handled dynamically in MainEngine
                if (endpoint.contains("threshold_profiles")) {
                    System.out.println("DEBUG [FetchMonitors]: Skipping pre-fetch for threshold endpoint: " + endpoint);
                    continue;
                }
                try {
                    String url = targetBaseUrl + endpoint;
                    System.out.println("DEBUG [FetchMonitors]: Pre-fetching Site24x7 endpoint: " + url);
                    String jsonResponse = GenericClient.fetch(url, targetHeaders);
                    
                    String key = endpoint.replace("/", "").split("_")[0] + "s";
                    if (endpoint.contains("user_groups")) key = "groups";
                    
                    List<Map<String, Object>> data = com.jayway.jsonpath.JsonPath.read(jsonResponse, "$.data");
                    finalResponse.put(key, data);
                    System.out.println("DEBUG [FetchMonitors]: Successfully fetched " + key + " with " + data.size() + " items");
                } catch (Exception e) {
                    System.err.println("WARNING [FetchMonitors]: Failed to pre-fetch endpoint '" + endpoint + "': " + e.getMessage());
                    // Continue processing - don't fail the entire request for optional data
                }
            }

            // Extract source vendor headers (DD-API-KEY, DD-APPLICATION-KEY, domain)
            Map<String, String> srcHeaders = new HashMap<>();
            input.forEach((k, v) -> { 
                if(!k.equals("vendor")) {
                    srcHeaders.put(k, v.toString());
                    System.out.println("DEBUG [FetchMonitors]: Source header: " + k + " = " + (k.toLowerCase().contains("key") ? "***" : v));
                }
            });

            System.out.println("DEBUG [FetchMonitors]: Calling MainEngine.fetchAndPrepare()...");
            
            MainEngine engine = new MainEngine();
            List<Map<String, Object>> preparedMonitors = engine.fetchAndPrepare(
                vendor, srcHeaders, normXml, mapXml, targetBaseUrl, targetHeaders
            );

            System.out.println("DEBUG [FetchMonitors]: MainEngine returned " + preparedMonitors.size() + " monitors");

            finalResponse.put("monitors", preparedMonitors);
            finalResponse.put("table_config", framework.XmlLoader.loadTableConfig(normXml));
            response.getWriter().write(finalResponse.toString());

        } catch (Exception e) {
            System.err.println("ERROR [FetchMonitors]: " + e.getMessage());
            e.printStackTrace(); 
            response.setStatus(500);
            writeError(response, "Fetch failed: " + e.getMessage());
        }
    }
    
    private JSONObject parseRequest(HttpServletRequest request) throws Exception {
        StringBuilder sb = new StringBuilder();
        String line;
        try (java.io.BufferedReader reader = request.getReader()) {
            while ((line = reader.readLine()) != null) sb.append(line);
        }
        return (JSONObject) new JSONParser(JSONParser.MODE_JSON_SIMPLE).parse(sb.toString());
    }

    private void writeError(HttpServletResponse response, String message) throws IOException {
        JSONObject errorJson = new JSONObject();
        errorJson.put("error", message);
        response.getWriter().write(errorJson.toString());
    }
}
