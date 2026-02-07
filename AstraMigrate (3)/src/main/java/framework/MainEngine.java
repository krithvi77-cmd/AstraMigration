package framework;

import org.json.JSONArray;
import org.json.JSONObject;
import com.jayway.jsonpath.JsonPath;
import com.jayway.jsonpath.PathNotFoundException;
import java.util.*;

/**
 * AstraMigrate Enterprise - Main Processing Engine
 * =================================================
 * 
 * Core transformation engine that:
 * 1. Fetches monitors from source vendor APIs
 * 2. Normalizes data using normalization-rules.xml
 * 3. Maps to Site24x7 format using site24x7-mappings.xml
 * 4. Resolves lookup IDs via Site24x7 API calls
 * 
 * @version 2.0.0
 */
public class MainEngine {

    // Cache for API lookup results (location_profiles, user_groups, etc.)
    private Map<String, Map<String, String>> globalCache = new HashMap<>();
    
    // Bridge from vendor types to framework types
    private Map<String, String> typeBridge = new HashMap<>();

    /**
     * Main entry point - fetches monitors from source vendor and prepares for Site24x7
     */
    public List<Map<String, Object>> fetchAndPrepare(
            String vendor,
            Map<String, String> srcHeaders,
            String normXml,
            String mapXml,
            String targetBaseUrl,
            Map<String, String> targetHeaders) throws Exception {

        List<Map<String, Object>> preparedList = new ArrayList<>();

        // Load configuration from XML files
        this.typeBridge = XmlLoader.loadTypeBridge(normXml, vendor);
        Map<String, List<Map<String, String>>> mappingRules = XmlLoader.loadMappings(mapXml, vendor);
        Map<String, Map<String, String>> normPaths = XmlLoader.loadNormalizationPaths(normXml, vendor);
        Map<String, String> vendorConfig = XmlLoader.getVendorMonitorConfig(normXml, vendor);

        System.out.println("=== AstraMigrate Engine Starting ===");
        System.out.println("DEBUG [MainEngine]: Vendor = " + vendor);
        System.out.println("DEBUG [MainEngine]: Type bridge mappings = " + typeBridge);
        System.out.println("DEBUG [MainEngine]: Available mapping rules = " + mappingRules.keySet());

        // Build the API URL
        String api = vendorConfig.get("api");
        String endpoint = vendorConfig.get("endpoint");

        if (api == null || api.isEmpty()) {
            throw new IllegalStateException("Vendor API URL missing for: " + vendor);
        }

        // Replace domain placeholder if present
        if (api.contains("{domain}")) {
            String actualDomain = srcHeaders.get("domain");
            if (actualDomain != null && !actualDomain.isEmpty()) {
                api = api.replace("{domain}", actualDomain.trim());
            } else {
                throw new RuntimeException("Domain credential is required but missing.");
            }
        }

        // Clean up URL
        api = api.replaceAll("/$", "");
        endpoint = (endpoint == null) ? "" : endpoint.replaceAll("^/", "");
        String finalUrl = api + (endpoint.isEmpty() ? "" : "/" + endpoint);

        System.out.println("DEBUG [MainEngine]: Fetching from URL = " + finalUrl);
        
        // Fetch raw data from vendor
        String rawData = GenericClient.fetch(finalUrl, srcHeaders);
        
        System.out.println("DEBUG [MainEngine]: Raw response length = " + rawData.length() + " chars");

        // Extract monitors array using configured JSONPath
        String rootPath = vendorConfig.getOrDefault("rootPath", "$");
        System.out.println("DEBUG [MainEngine]: Using rootPath = " + rootPath);
        
        Object listObj = JsonPath.read(rawData, rootPath);
        JSONArray monitors = new JSONArray(listObj instanceof List ? (List<?>) listObj : new ArrayList<>());
        
        System.out.println("DEBUG [MainEngine]: Total monitors fetched = " + monitors.length());

        // Process each monitor
        for (int i = 0; i < monitors.length(); i++) {
            JSONObject sourceJson = monitors.getJSONObject(i);
            String monitorRawString = sourceJson.toString();
            
            // Determine the framework type from vendor type/subtype
            String frameworkType = determineFrameworkType(sourceJson, i);
            
            if (frameworkType == null || frameworkType.isEmpty()) {
                System.out.println("DEBUG [MainEngine]: Skipping monitor[" + i + "] - no framework type mapping");
                continue;
            }

            // Check if we have mapping rules for this type
            if (!mappingRules.containsKey(frameworkType)) {
                System.out.println("DEBUG [MainEngine]: Skipping monitor[" + i + "] - no mapping rules for type: " + frameworkType);
                System.out.println("DEBUG [MainEngine]:   Available mapping types: " + mappingRules.keySet());
                continue;
            }

            System.out.println("DEBUG [MainEngine]: Processing monitor[" + i + "] as type: " + frameworkType);

            // Create the target model
            Model model = new Model();
            Map<String, String> normPathsForType = normPaths.get(frameworkType);
            
            if (normPathsForType == null) {
                normPathsForType = new HashMap<>();
                System.out.println("DEBUG [MainEngine]: Warning - no normalization paths for type: " + frameworkType);
            }

            // Apply mapping rules
            for (Map<String, String> rule : mappingRules.get(frameworkType)) {
                String targetField = rule.get("target");
                Object finalValue = null;

                try {
                    if ("api".equalsIgnoreCase(rule.get("resolve"))) {
                        // Resolve via Site24x7 API lookup
                        finalValue = resolveViaApiLookup(rule, targetField, frameworkType, 
                                                          targetBaseUrl, targetHeaders, 
                                                          monitorRawString, normPathsForType);
                    } else {
                        // Direct field extraction and transformation
                        finalValue = extractAndTransform(rule, monitorRawString, normPathsForType);
                    }
                } catch (Exception e) {
                    System.err.println("WARNING [MainEngine]: Error processing field '" + targetField + "': " + e.getMessage());
                    finalValue = rule.get("default");
                }

                if (finalValue != null) {
                    model.addField(targetField, finalValue);
                }
            }
            
            preparedList.add(model.data);
            System.out.println("DEBUG [MainEngine]: Successfully processed monitor[" + i + "]: " + model.data.get("display_name"));
        }
        
        System.out.println("=== AstraMigrate Engine Complete ===");
        System.out.println("DEBUG [MainEngine]: Total monitors processed = " + preparedList.size());
        
        return preparedList;
    }

    /**
     * Determines the framework type from vendor-specific type fields
     */
    private String determineFrameworkType(JSONObject sourceJson, int index) {
        // Extract type and subtype (case-insensitive)
        String sourceType = sourceJson.optString("type", "").toLowerCase().trim();
        String sourceSubtype = sourceJson.optString("subtype", "").toLowerCase().trim();
        
        System.out.println("DEBUG [MainEngine]: Monitor[" + index + "] raw type='" + sourceType + "', subtype='" + sourceSubtype + "'");

        String frameworkType = null;
        
        // Priority 1: Try subtype first (more specific matching)
        if (!sourceSubtype.isEmpty()) {
            frameworkType = typeBridge.get(sourceSubtype);
            if (frameworkType != null) {
                System.out.println("DEBUG [MainEngine]:   Matched by subtype '" + sourceSubtype + "' -> " + frameworkType);
                return frameworkType;
            }
        }
        
        // Priority 2: Try type
        if (!sourceType.isEmpty()) {
            frameworkType = typeBridge.get(sourceType);
            if (frameworkType != null) {
                System.out.println("DEBUG [MainEngine]:   Matched by type '" + sourceType + "' -> " + frameworkType);
                return frameworkType;
            }
        }
        
        // Priority 3: Try combined key (type:subtype)
        if (!sourceType.isEmpty() && !sourceSubtype.isEmpty()) {
            String combinedKey = sourceType + ":" + sourceSubtype;
            frameworkType = typeBridge.get(combinedKey);
            if (frameworkType != null) {
                System.out.println("DEBUG [MainEngine]:   Matched by combined '" + combinedKey + "' -> " + frameworkType);
                return frameworkType;
            }
        }
        
        System.out.println("DEBUG [MainEngine]:   No mapping found. Available bridges: " + typeBridge.keySet());
        return null;
    }

    /**
     * Resolves a field value via Site24x7 API lookup
     */
    private Object resolveViaApiLookup(Map<String, String> rule, String targetField, 
                                        String frameworkType, String targetBaseUrl,
                                        Map<String, String> targetHeaders,
                                        String monitorRawString, 
                                        Map<String, String> normPathsForType) {
        
        String lookupEndpoint = rule.get("endpoint");
        if (lookupEndpoint == null || lookupEndpoint.isEmpty()) {
            return rule.get("default");
        }
        
        // Special handling for threshold profiles - filter by monitor type
        if ("threshold_profile_id".equalsIgnoreCase(targetField) && !frameworkType.isEmpty()) {
            String typeFilter = frameworkType.toUpperCase();
            if (!lookupEndpoint.contains("threshold_type")) {
                lookupEndpoint += lookupEndpoint.contains("?") 
                    ? "&threshold_type=" + typeFilter 
                    : "?threshold_type=" + typeFilter;
            }
        }

        String cacheUrl = targetBaseUrl.replaceAll("/$", "") + "/" + lookupEndpoint.replaceAll("^/", "");

        // Load into cache if not present
        if (!globalCache.containsKey(lookupEndpoint)) {
            loadCacheFromApi(cacheUrl, targetHeaders, lookupEndpoint, rule);
        }

        Map<String, String> cacheData = globalCache.getOrDefault(lookupEndpoint, new HashMap<>());
        
        // For list types, return all IDs
        if ("list".equalsIgnoreCase(rule.get("type"))) {
            if (!cacheData.isEmpty()) {
                return new ArrayList<>(cacheData.values());
            }
            return rule.get("default");
        }
        
        // For single value, try to match by name or use default
        String sourceKey = rule.get("sourceKey");
        String path = (normPathsForType != null) ? normPathsForType.get(sourceKey) : null;
        Object extractedValue = extractValue(monitorRawString, path, rule.get("default"));
        String lookupName = String.valueOf(extractedValue);
        
        // Try to find in cache
        String resolvedId = cacheData.get(lookupName);
        if (resolvedId == null) {
            // Use first available or default
            if (!cacheData.isEmpty()) {
                resolvedId = cacheData.values().iterator().next();
            } else {
                resolvedId = rule.get("default");
            }
        }
        
        return resolvedId;
    }

    /**
     * Extracts a field value and applies transformation
     */
    private Object extractAndTransform(Map<String, String> rule, String monitorRawString,
                                        Map<String, String> normPathsForType) {
        String sourceKey = rule.get("sourceKey");
        String path = (normPathsForType != null) ? normPathsForType.get(sourceKey) : null;
        
        Object rawVal = extractValue(monitorRawString, path, rule.get("default"));
        
        // Apply transformation if specified
        String transform = rule.get("transform");
        if (transform != null && !transform.isEmpty()) {
            rawVal = TransformLibrary.execute(transform, rawVal);
        }
        
        return rawVal;
    }

    /**
     * Extracts a value from JSON using JSONPath
     */
    private Object extractValue(String json, String path, String defaultValue) {
        try {
            if (path == null || path.isEmpty()) {
                return defaultValue;
            }
            Object result = JsonPath.read(json, path);
            return (result == null) ? defaultValue : result;
        } catch (PathNotFoundException e) {
            return defaultValue;
        } catch (Exception e) {
            System.err.println("WARNING [MainEngine]: JSONPath extraction failed for path '" + path + "': " + e.getMessage());
            return defaultValue;
        }
    }

    /**
     * Loads lookup data from Site24x7 API into cache
     */
    private void loadCacheFromApi(String url, Map<String, String> headers, 
                                   String endpoint, Map<String, String> rule) {
        System.out.println("DEBUG [MainEngine]: Loading cache from: " + url);
        
        try {
            String resp = GenericClient.fetch(url, headers);
            String responsePath = rule.getOrDefault("responsePath", "$.data");
            String nameKey = rule.get("matchOn");
            String idKey = rule.get("idField");
            
            List<Map<String, Object>> items = JsonPath.read(resp, responsePath);

            Map<String, String> subCache = new HashMap<>();
            for (Map<String, Object> item : items) {
                String key = String.valueOf(item.get(nameKey));
                String val = String.valueOf(item.get(idKey));
                subCache.put(key, val);
            }
            
            System.out.println("DEBUG [MainEngine]: Cache loaded for '" + endpoint + "' with " + subCache.size() + " entries");
            globalCache.put(endpoint, subCache);
            
        } catch (Exception e) {
            System.err.println("WARNING [MainEngine]: Failed to load cache for '" + endpoint + "': " + e.getMessage());
            globalCache.put(endpoint, new HashMap<>());
        }
    }
}
