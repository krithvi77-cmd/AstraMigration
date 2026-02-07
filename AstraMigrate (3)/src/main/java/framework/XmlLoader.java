package framework;

import org.w3c.dom.*;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.File;
import java.util.*;

/**
 * AstraMigrate Enterprise - XML Configuration Loader
 * ====================================================
 * 
 * Parses and loads configuration from:
 * - normalization-rules.xml: Vendor-specific field mappings and JSONPaths
 * - site24x7-mappings.xml: Target Site24x7 API field mappings
 * 
 * @version 2.0.0
 */
public class XmlLoader {

    /**
     * Loads the type bridge mapping from vendor types to framework types.
     * This maps vendor-specific type identifiers (e.g., "api", "browser", "http", "websocket")
     * to normalized framework types (e.g., "REST_API", "URL", "WEBSOCKET")
     * 
     * @param path Path to normalization-rules.xml
     * @param vendorName Vendor name (e.g., "datadog", "newrelic")
     * @return Map of vendor type/subtype -> framework type
     */
    public static Map<String, String> loadTypeBridge(String path, String vendorName) throws Exception {
        Map<String, String> bridge = new HashMap<>();
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList vendors = doc.getElementsByTagName("vendor");
        
        for (int i = 0; i < vendors.getLength(); i++) {
            Element v = (Element) vendors.item(i);
            if (!v.getAttribute("name").equalsIgnoreCase(vendorName)) continue;
            
            NodeList types = v.getElementsByTagName("monitor-type");
            for (int j = 0; j < types.getLength(); j++) {
                Element t = (Element) types.item(j);
                String frameworkType = t.getAttribute("framework-type");
                String vendorType = t.getAttribute("vendor-type").toLowerCase().trim();
                String subType = t.getAttribute("sub-type").toLowerCase().trim();
                
                // Add vendor-type mapping
                if (!vendorType.isEmpty()) {
                    bridge.put(vendorType, frameworkType);
                    System.out.println("DEBUG [XmlLoader]: Bridge mapping: '" + vendorType + "' -> '" + frameworkType + "'");
                }
                
                // Add sub-type mapping (more specific)
                if (!subType.isEmpty()) {
                    bridge.put(subType, frameworkType);
                    System.out.println("DEBUG [XmlLoader]: Bridge mapping: '" + subType + "' -> '" + frameworkType + "'");
                }
            }
        }
        
        System.out.println("DEBUG [XmlLoader]: Total bridge mappings loaded: " + bridge.size());
        return bridge;
    }

    /**
     * Loads JSONPath mappings for extracting fields from vendor API responses.
     * Maps normalized field names to their JSONPath expressions.
     * 
     * @param path Path to normalization-rules.xml
     * @param vendorName Vendor name
     * @return Map of frameworkType -> (normalizedFieldName -> JSONPath)
     */
    public static Map<String, Map<String, String>> loadNormalizationPaths(String path, String vendorName) 
            throws Exception {
        Map<String, Map<String, String>> normMap = new HashMap<>();
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList vendors = doc.getElementsByTagName("vendor");

        for (int i = 0; i < vendors.getLength(); i++) {
            Element v = (Element) vendors.item(i);
            if (!v.getAttribute("name").equalsIgnoreCase(vendorName)) continue;

            NodeList types = v.getElementsByTagName("monitor-type");
            for (int j = 0; j < types.getLength(); j++) {
                Element t = (Element) types.item(j);
                String frameworkType = t.getAttribute("framework-type");
                Map<String, String> fieldPaths = normMap.getOrDefault(frameworkType, new HashMap<>());

                NodeList fields = t.getElementsByTagName("field");
                for (int k = 0; k < fields.getLength(); k++) {
                    Element f = (Element) fields.item(k);
                    String normalizedName = getTag(f, "normalized-name");
                    String jsonPath = getTag(f, "source-jsonpath");
                    
                    if (!normalizedName.isEmpty() && !jsonPath.isEmpty()) {
                        fieldPaths.put(normalizedName, jsonPath);
                    }
                }
                
                normMap.put(frameworkType, fieldPaths);
            }
        }
        
        System.out.println("DEBUG [XmlLoader]: Loaded normalization paths for types: " + normMap.keySet());
        return normMap;
    }

    /**
     * Loads mapping rules from site24x7-mappings.xml.
     * These rules define how to transform normalized data to Site24x7 API format.
     * 
     * @param path Path to site24x7-mappings.xml
     * @param vendorName Vendor name (for vendor-specific defaults)
     * @return Map of monitorType -> list of field mapping rules
     */
    public static Map<String, List<Map<String, String>>> loadMappings(String path, String vendorName) 
            throws Exception {
        Map<String, List<Map<String, String>>> mappings = new HashMap<>();
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList types = doc.getElementsByTagName("monitor-type");

        for (int i = 0; i < types.getLength(); i++) {
            Element t = (Element) types.item(i);
            String typeName = t.getAttribute("name");
            
            // Skip table-config entries (they don't have "name" or have display-name)
            if (typeName.isEmpty()) continue;
            
            List<Map<String, String>> fields = new ArrayList<>();
            NodeList fNodes = t.getElementsByTagName("field");

            for (int j = 0; j < fNodes.getLength(); j++) {
                Element f = (Element) fNodes.item(j);
                Map<String, String> m = new HashMap<>();
                
                // Basic field info
                m.put("target", f.getAttribute("target-field"));
                m.put("type", f.getAttribute("type"));
                m.put("transform", getTag(f, "transform"));
                m.put("resolve", getTag(f, "resolve-by"));
                
                // Lookup endpoint configuration
                NodeList endpointNodes = f.getElementsByTagName("lookup-endpoint");
                if (endpointNodes.getLength() > 0) {
                    Element ep = (Element) endpointNodes.item(0);
                    m.put("endpoint", ep.getTextContent().trim());
                    m.put("responsePath", ep.getAttribute("response-path"));
                }

                m.put("matchOn", getTag(f, "match-on"));
                m.put("idField", getTag(f, "id-field"));
                m.put("default", getTag(f, "default-value"));

                // Vendor-specific overrides
                NodeList vendorNodes = f.getElementsByTagName("vendor");
                for (int k = 0; k < vendorNodes.getLength(); k++) {
                    Element v = (Element) vendorNodes.item(k);
                    if (v.getAttribute("name").equalsIgnoreCase(vendorName)) {
                        String sourceKey = getTag(v, "source-key");
                        if (!sourceKey.isEmpty()) {
                            m.put("sourceKey", sourceKey);
                        }
                        String vendorDefault = getTag(v, "default-value");
                        if (!vendorDefault.isEmpty()) {
                            m.put("default", vendorDefault);
                        }
                    }
                }
                
                fields.add(m);
            }
            
            mappings.put(typeName, fields);
        }
        
        System.out.println("DEBUG [XmlLoader]: Loaded mapping rules for types: " + mappings.keySet());
        return mappings;
    }

    /**
     * Loads table configuration used for rendering monitor tables in the UI.
     *
     * @param path Path to normalization-rules.xml
     * @return Map of monitor type -> table configuration
     */
    public static Map<String, Object> loadTableConfig(String path) throws Exception {
        Map<String, Object> tableConfig = new LinkedHashMap<>();
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList tableConfigs = doc.getElementsByTagName("table-config");
        if (tableConfigs.getLength() == 0) {
            return tableConfig;
        }

        Element tableConfigNode = (Element) tableConfigs.item(0);
        Map<String, Map<String, Object>> typeConfigs = new LinkedHashMap<>();

        NodeList groupFieldNodes = tableConfigNode.getElementsByTagName("group-field");
        if (groupFieldNodes.getLength() > 0) {
            Element groupFieldNode = (Element) groupFieldNodes.item(0);
            String groupField = groupFieldNode.getAttribute("name");
            if (groupField != null && !groupField.trim().isEmpty()) {
                tableConfig.put("groupField", groupField.trim());
            }
            String groupLabel = groupFieldNode.getAttribute("label");
            if (groupLabel != null && !groupLabel.trim().isEmpty()) {
                tableConfig.put("groupLabel", groupLabel.trim());
            }
        }

        List<String> hiddenFields = new ArrayList<>();
        NodeList hiddenFieldsNodes = tableConfigNode.getElementsByTagName("hidden-fields");
        if (hiddenFieldsNodes.getLength() > 0) {
            Element hiddenFieldsNode = (Element) hiddenFieldsNodes.item(0);
            NodeList fieldNodes = hiddenFieldsNode.getElementsByTagName("field");
            for (int i = 0; i < fieldNodes.getLength(); i++) {
                Element fieldNode = (Element) fieldNodes.item(i);
                String fieldName = fieldNode.getAttribute("name");
                if (fieldName != null && !fieldName.trim().isEmpty()) {
                    hiddenFields.add(fieldName.trim());
                }
            }
        }

        List<Map<String, Object>> lookupFields = new ArrayList<>();
        NodeList lookupFieldsNodes = tableConfigNode.getElementsByTagName("lookup-fields");
        if (lookupFieldsNodes.getLength() > 0) {
            Element lookupFieldsNode = (Element) lookupFieldsNodes.item(0);
            NodeList lookupNodes = lookupFieldsNode.getElementsByTagName("lookup");
            for (int i = 0; i < lookupNodes.getLength(); i++) {
                Element lookupNode = (Element) lookupNodes.item(i);
                String field = lookupNode.getAttribute("field");
                String dataKey = lookupNode.getAttribute("data-key");
                String labelField = lookupNode.getAttribute("label-field");
                String valueField = lookupNode.getAttribute("value-field");
                if (field == null || field.trim().isEmpty() || dataKey == null || dataKey.trim().isEmpty()) {
                    continue;
                }
                Map<String, Object> lookup = new LinkedHashMap<>();
                lookup.put("field", field.trim());
                lookup.put("dataKey", dataKey.trim());
                if (labelField != null && !labelField.trim().isEmpty()) {
                    lookup.put("labelField", labelField.trim());
                }
                if (valueField != null && !valueField.trim().isEmpty()) {
                    lookup.put("valueField", valueField.trim());
                }
                String label = lookupNode.getAttribute("label");
                if (label != null && !label.trim().isEmpty()) {
                    lookup.put("label", label.trim());
                }
                String multi = lookupNode.getAttribute("multi");
                if (multi != null && !multi.trim().isEmpty()) {
                    lookup.put("multi", Boolean.parseBoolean(multi.trim()));
                }
                lookupFields.add(lookup);
            }
        }

        NodeList monitorTypes = tableConfigNode.getElementsByTagName("monitor-type");

        for (int i = 0; i < monitorTypes.getLength(); i++) {
            Element typeNode = (Element) monitorTypes.item(i);
            String typeName = typeNode.getAttribute("name");
            if (typeName == null || typeName.trim().isEmpty()) {
                continue;
            }

            Map<String, Object> config = new LinkedHashMap<>();
            String displayName = typeNode.getAttribute("display-name");
            if (displayName != null && !displayName.trim().isEmpty()) {
                config.put("displayName", displayName.trim());
            }

            List<Map<String, Object>> columns = new ArrayList<>();
            NodeList columnNodes = typeNode.getElementsByTagName("column");
            for (int j = 0; j < columnNodes.getLength(); j++) {
                Element columnNode = (Element) columnNodes.item(j);
                String field = columnNode.getAttribute("field");
                if (field == null || field.trim().isEmpty()) {
                    continue;
                }

                Map<String, Object> column = new LinkedHashMap<>();
                column.put("field", field.trim());

                String label = columnNode.getAttribute("label");
                if (label != null && !label.trim().isEmpty()) {
                    column.put("label", label.trim());
                }

                String editable = columnNode.getAttribute("editable");
                if (editable != null && !editable.trim().isEmpty()) {
                    column.put("editable", Boolean.parseBoolean(editable.trim()));
                }

                String width = columnNode.getAttribute("width");
                if (width != null && !width.trim().isEmpty()) {
                    column.put("width", width.trim());
                }

                columns.add(column);
            }

            config.put("columns", columns);
            typeConfigs.put(typeName.trim().toUpperCase(), config);
        }

        if (!hiddenFields.isEmpty()) {
            tableConfig.put("hiddenFields", hiddenFields);
        }
        if (!lookupFields.isEmpty()) {
            tableConfig.put("lookupFields", lookupFields);
        }
        tableConfig.put("types", typeConfigs);

        System.out.println("DEBUG [XmlLoader]: Loaded table config for types: " + typeConfigs.keySet());
        return tableConfig;
    }

    /**
     * Gets all lookup endpoints defined in the mappings file.
     * 
     * @param path Path to site24x7-mappings.xml
     * @return List of unique endpoint paths
     */
    public static List<String> getLookupEndpoints(String path) {
        Set<String> endpoints = new LinkedHashSet<>();
        try {
            Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
            NodeList nl = doc.getElementsByTagName("lookup-endpoint");
            for (int i = 0; i < nl.getLength(); i++) {
                String endpoint = nl.item(i).getTextContent().trim();
                if (!endpoint.isEmpty()) {
                    endpoints.add(endpoint);
                }
            }
        } catch (Exception e) {
            System.err.println("WARNING [XmlLoader]: Failed to load lookup endpoints: " + e.getMessage());
        }
        return new ArrayList<>(endpoints);
    }

    /**
     * Gets vendor-specific monitor API configuration.
     * 
     * @param path Path to normalization-rules.xml
     * @param vendorName Vendor name
     * @return Map containing "api", "endpoint", and "rootPath"
     */
    public static Map<String, String> getVendorMonitorConfig(String path, String vendorName) throws Exception {
        Map<String, String> config = new HashMap<>();
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList vendors = doc.getElementsByTagName("vendor");

        for (int i = 0; i < vendors.getLength(); i++) {
            Element v = (Element) vendors.item(i);
            if (!v.getAttribute("name").equalsIgnoreCase(vendorName)) continue;

            // Get API base URL
            Node apiNode = v.getElementsByTagName("api").item(0);
            if (apiNode != null) {
                config.put("api", apiNode.getTextContent().trim());
            }

            // Get monitors endpoint configuration
            Element monitors = (Element) v.getElementsByTagName("monitors").item(0);
            if (monitors != null) {
                config.put("endpoint", monitors.getAttribute("endpoint"));
                config.put("rootPath", monitors.getAttribute("root-path"));
            }
            
            break;
        }
        
        System.out.println("DEBUG [XmlLoader]: Vendor config for '" + vendorName + "': " + config);
        return config;
    }

    /**
     * Gets required credentials for a vendor.
     * 
     * @param path Path to normalization-rules.xml
     * @param vendorName Vendor name
     * @return List of credential key IDs
     */
    public static List<String> getRequiredCredentials(String path, String vendorName) throws Exception {
        List<String> requirements = new ArrayList<>();
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList vendors = doc.getElementsByTagName("vendor");

        for (int i = 0; i < vendors.getLength(); i++) {
            Element v = (Element) vendors.item(i);
            if (v.getAttribute("name").equalsIgnoreCase(vendorName)) {
                NodeList keys = v.getElementsByTagName("key");
                for (int j = 0; j < keys.getLength(); j++) {
                    requirements.add(((Element) keys.item(j)).getAttribute("id"));
                }
                break;
            }
        }
        
        return requirements;
    }

    /**
     * Gets regional configuration (accounts URL, base URL) for a data center.
     * 
     * @param path Path to site24x7-mappings.xml
     * @param dcId Data center ID (e.g., "in", "us", "eu")
     * @return Map containing "accounts-url" and "base-url"
     */
    public static Map<String, String> getRegionConfig(String path, String dcId) throws Exception {
        Map<String, String> config = new HashMap<>();
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList regions = doc.getElementsByTagName("region");

        for (int i = 0; i < regions.getLength(); i++) {
            Element r = (Element) regions.item(i);
            if (r.getAttribute("id").equalsIgnoreCase(dcId)) {
                config.put("accounts-url", r.getAttribute("accounts-url"));
                config.put("base-url", r.getAttribute("base-url"));
                System.out.println("DEBUG [XmlLoader]: Region config for '" + dcId + "': " + config);
                return config;
            }
        }
        
        System.out.println("WARNING [XmlLoader]: No region config found for '" + dcId + "'");
        return config;
    }

    /**
     * Gets a global setting value from the mappings file.
     * 
     * @param path Path to site24x7-mappings.xml
     * @param tagName Tag name to retrieve
     * @return Tag text content or empty string
     */
    public static String getSetting(String path, String tagName) throws Exception {
        Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(path));
        NodeList settings = doc.getElementsByTagName(tagName);
        return (settings.getLength() > 0) ? settings.item(0).getTextContent().trim() : "";
    }

    /**
     * Helper method to get text content of a child tag.
     */
    private static String getTag(Element e, String tag) {
        NodeList nl = e.getElementsByTagName(tag);
        return (nl.getLength() > 0) ? nl.item(0).getTextContent().trim() : "";
    }
}
