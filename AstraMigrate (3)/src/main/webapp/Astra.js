/**
 * AstraMigrate Enterprise - Frontend Controller
 * ==============================================
 * 
 * Enterprise-grade monitor migration tool with dynamic table rendering
 * driven by XML configuration. No hardcoded tables - everything is
 * dynamically generated from server response and table-config XML.
 * 
 * @version 2.0.0
 * @author AstraMigrate Team
 */

'use strict';

// ============================================================================
// ENTERPRISE CONFIGURATION
// ============================================================================
const AstraConfig = {
    BASE_URL: window.location.origin + window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/')),
    API_TIMEOUT: 30000,
    MAX_RETRIES: 3,
    DEBUG_MODE: true,
    
    // Table display configuration (fallback if XML not loaded)
    TABLE_CONFIG: {
        'REST_API': {
            displayName: 'REST API Monitors',
            
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'website', label: 'URL/Endpoint', editable: true },
                { field: 'http_method', label: 'Method', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        },
        'RESTAPI': {
            displayName: 'REST API Monitors',
            
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'website', label: 'URL/Endpoint', editable: true },
                { field: 'http_method', label: 'Method', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        },
        'URL': {
            displayName: 'URL/Website Monitors',
            
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'website', label: 'Website URL', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        },
        'WEBSOCKET': {
            displayName: 'WebSocket Monitors',
           
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'website', label: 'WebSocket URL', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        },
        'SSL_CERT': {
            displayName: 'SSL Certificate Monitors',
           
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'website', label: 'Host', editable: true },
                { field: 'port', label: 'Port', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        },
        'DNS': {
            displayName: 'DNS Monitors',
            
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'domain_name', label: 'Domain', editable: true },
                { field: 'dns_host', label: 'DNS Server', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        },
        'PORT': {
            displayName: 'Port/TCP Monitors',
            
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'host_name', label: 'Host', editable: true },
                { field: 'port', label: 'Port', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        },
        'PING': {
            displayName: 'Ping Monitors',
           
            columns: [
                { field: 'display_name', label: 'Monitor Name', editable: true },
                { field: 'host_name', label: 'Host/IP', editable: true },
                { field: 'check_frequency', label: 'Interval (min)', editable: true }
            ]
        }
    },
    
    // Hidden fields that should not appear in tables
    HIDDEN_FIELDS: [
        'threshold_profile_id',
        'user_group_ids', 
        'location_profile_id',
        'notification_profile_id',
        '__idx',
        '__originalIndex',
        'type'
    ],
    
    // Lookup fields that need dropdown selectors
    LOOKUP_FIELDS: {
        'location_profile_id': { dataKey: 'locations', labelField: 'profile_name', valueField: 'profile_id' },
        'notification_profile_id': { dataKey: 'notifications', labelField: 'profile_name', valueField: 'profile_id' },
        'user_group_ids': { dataKey: 'groups', labelField: 'display_name', valueField: 'user_group_id' }
    }
};

// ============================================================================
// STATE MANAGEMENT
// ============================================================================
class AstraState {
    constructor() {
        this.currentStep = 1;
        this.selectedVendor = null;
        this.fetchedData = null;
        this.lookupData = {};
        this.tableConfig = { ...AstraConfig.TABLE_CONFIG };
    }
    
    reset() {
        this.currentStep = 1;
        this.selectedVendor = null;
        this.fetchedData = null;
        this.lookupData = {};
    }
}

const state = new AstraState();

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================
const Utils = {
    log: (level, message, data = null) => {
        if (!AstraConfig.DEBUG_MODE && level === 'debug') return;
        const timestamp = new Date().toISOString();
        const prefix = `[Astra ${level.toUpperCase()}] ${timestamp}:`;
        if (data) {
            console[level === 'error' ? 'error' : 'log'](prefix, message, data);
        } else {
            console[level === 'error' ? 'error' : 'log'](prefix, message);
        }
    },
    
    escapeHtml: (text) => {
        if (text === null || text === undefined) return '';
        const div = document.createElement('div');
        div.textContent = String(text);
        return div.innerHTML;
    },
    
    formatFieldLabel: (field) => {
        return field
            .replace(/_/g, ' ')
            .replace(/([A-Z])/g, ' $1')
            .split(' ')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
            .join(' ')
            .trim();
    },
    
    deepClone: (obj) => {
        return JSON.parse(JSON.stringify(obj));
    },
    
    debounce: (func, wait) => {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }
};

// ============================================================================
// API SERVICE
// ============================================================================
const ApiService = {
    async fetch(endpoint, payload, options = {}) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), options.timeout || AstraConfig.API_TIMEOUT);
        
        try {
            Utils.log('debug', `API Request: ${endpoint}`, payload);
            
            const response = await fetch(`${AstraConfig.BASE_URL}/${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: controller.signal
            });
            
            clearTimeout(timeoutId);
            
            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(errorText || `HTTP ${response.status}`);
            }
            
            const data = await response.json();
            Utils.log('debug', `API Response: ${endpoint}`, data);
            return data;
            
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error('Request timeout - please try again');
            }
            throw error;
        }
    }
};

// ============================================================================
// TABLE RENDERER (ENTERPRISE DYNAMIC TABLES)
// ============================================================================
const TableRenderer = {
    /**
     * Renders all monitor tables dynamically based on monitor types
     * @param {Object} data - The fetched data containing monitors and lookup data
     */
    renderAllTables(data) {
        const wrapper = document.getElementById('monitorsTableWrapper');
        if (!wrapper) {
            Utils.log('error', 'Monitor table wrapper not found');
            return;
        }
        
        wrapper.innerHTML = '';
        
        // Hide global metadata filters
        const globalFilters = document.getElementById('globalMetadataFilters');
        if (globalFilters) {
            globalFilters.style.display = 'none';
        }
        
        // Store lookup data for later use
        state.lookupData = {
            locations: data.locations || [],
            notifications: data.notifications || [],
            groups: data.groups || []
        };
        
        Utils.log('debug', 'Lookup data loaded:', {
            locations: state.lookupData.locations.length,
            notifications: state.lookupData.notifications.length,
            groups: state.lookupData.groups.length
        });
        
        const monitors = data.monitors || [];
        if (monitors.length === 0) {
            wrapper.innerHTML = this.renderEmptyState();
            return;
        }
        
        // Group monitors by type
        const groupedMonitors = this.groupMonitorsByType(monitors);
        
        Utils.log('info', 'Monitor types found:', Object.keys(groupedMonitors));
        Utils.log('info', 'Monitor counts by type:', 
            Object.entries(groupedMonitors).map(([type, mons]) => `${type}: ${mons.length}`).join(', '));
        
        // Render summary header
        const summaryHeader = this.renderSummaryHeader(monitors.length, Object.keys(groupedMonitors).length);
        wrapper.appendChild(summaryHeader);
        
        // Render each monitor type as a separate table
        Object.entries(groupedMonitors).forEach(([monitorType, typeMonitors]) => {
            const tableSection = this.renderMonitorTypeTable(monitorType, typeMonitors);
            wrapper.appendChild(tableSection);
        });
        
        // Attach event listeners
        this.attachTableEventListeners(wrapper);
    },
    
    /**
     * Renders summary header with counts
     */
    renderSummaryHeader(totalMonitors, typeCount) {
        const header = document.createElement('div');
        header.className = 'monitors-summary-header';
        header.innerHTML = `
            <div class="summary-stats">
                <div class="stat-item">
                    <span class="stat-value">${totalMonitors}</span>
                    <span class="stat-label">Total Monitors</span>
                </div>
                <div class="stat-item">
                    <span class="stat-value">${typeCount}</span>
                    <span class="stat-label">Monitor Types</span>
                </div>
                <div class="stat-item">
                    <span class="stat-value" id="selectedCount">${totalMonitors}</span>
                    <span class="stat-label">Selected</span>
                </div>
            </div>
            <div class="summary-actions">
                <button class="btn-secondary select-all-global" id="selectAllGlobal">
                    <span>☑️</span> Select All
                </button>
                <button class="btn-secondary deselect-all-global" id="deselectAllGlobal">
                    <span>☐</span> Deselect All
                </button>
            </div>
        `;
        return header;
    },
    
    /**
     * Groups monitors by their type field
     */
    groupMonitorsByType(monitors) {
        return monitors.reduce((groups, monitor, index) => {
            // Get the type from the monitor - use 'type' field which contains Site24x7 type
            const monitorType = (monitor.type || 'UNKNOWN').toUpperCase();
            
            if (!groups[monitorType]) {
                groups[monitorType] = [];
            }
            
            // Store original index for reference
            groups[monitorType].push({
                ...monitor,
                __originalIndex: index
            });
            
            return groups;
        }, {});
    },
    
    /**
     * Renders a single monitor type table
     */
    renderMonitorTypeTable(monitorType, monitors) {
        const section = document.createElement('div');
        section.className = 'monitor-type-section';
        section.dataset.monitorType = monitorType;
        
        // Get table configuration for this type
        const config = state.tableConfig[monitorType] || this.generateDefaultConfig(monitorType, monitors);
        
        Utils.log('debug', `Rendering table for ${monitorType} with config:`, config);
        
        // Create section header
        const header = document.createElement('div');
        header.className = 'monitor-type-header';
        header.innerHTML = `
            <div class="monitor-type-title">
                
                <h3>${config.displayName || monitorType}</h3>
                <span class="monitor-count-badge">${monitors.length}</span>
            </div>
            <div class="monitor-type-actions">
                <label class="select-all-label">
                    <input type="checkbox" class="type-select-all" checked>
                    <span>Select All ${monitorType}</span>
                </label>
                <button class="btn-icon collapse-btn" title="Collapse">
                    <span>▼</span>
                </button>
            </div>
        `;
        section.appendChild(header);
        
        // Create table wrapper
        const tableWrapper = document.createElement('div');
        tableWrapper.className = 'type-table-wrapper';
        
        // Build table
        const table = document.createElement('table');
        table.className = 'monitors-table enterprise-table';
        table.innerHTML = this.buildTableHeader(config.columns, monitorType);
        table.innerHTML += this.buildTableBody(monitors, config.columns);
        
        tableWrapper.appendChild(table);
        section.appendChild(tableWrapper);
        
        return section;
    },
    
    /**
     * Generates default column configuration from monitor data
     */
    generateDefaultConfig(monitorType, monitors) {
        if (monitors.length === 0) {
            return {
                displayName: monitorType + ' Monitors',
                
                columns: []
            };
        }
        
        // Extract all unique keys from monitors
        const allKeys = new Set();
        monitors.forEach(m => {
            Object.keys(m).forEach(k => {
                if (!AstraConfig.HIDDEN_FIELDS.includes(k)) {
                    allKeys.add(k);
                }
            });
        });
        
        // Prioritize important fields
        const priorityFields = ['display_name', 'website', 'host_name', 'domain_name', 'http_method', 'check_frequency', 'port', 'timeout'];
        const sortedKeys = [...allKeys].sort((a, b) => {
            const aIdx = priorityFields.indexOf(a);
            const bIdx = priorityFields.indexOf(b);
            if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
            if (aIdx !== -1) return -1;
            if (bIdx !== -1) return 1;
            return a.localeCompare(b);
        });
        
        // Limit columns to prevent overcrowding
        const limitedKeys = sortedKeys.slice(0, 5);
        
        return {
            displayName: Utils.formatFieldLabel(monitorType) + ' Monitors',
            
            columns: limitedKeys.map(key => ({
                field: key,
                label: Utils.formatFieldLabel(key),
                editable: true
            }))
        };
    },
 
    
    /**
     * Builds table header HTML
     */
    buildTableHeader(columns, monitorType) {
        let html = '<thead><tr>';
        html += '<th class="checkbox-col"><input type="checkbox" class="table-select-all" checked title="Select all in this table"></th>';
        
        // Add type column first
        html += `<th class="type-col">Type</th>`;
        
        // Add configured columns
        columns.forEach(col => {
            html += `<th>${Utils.escapeHtml(col.label)}</th>`;
        });
        
        // Add lookup columns (Location, Notification, Group)
        html += '<th>Location Profile</th>';
        html += '<th>Notification Profile</th>';
        html += '<th>User Group</th>';
        html += '<th class="action-col">Actions</th>';
        html += '</tr></thead>';
        
        return html;
    },
    
    /**
     * Builds table body HTML
     */
    buildTableBody(monitors, columns) {
        let html = '<tbody>';
        
        monitors.forEach((monitor, idx) => {
            const originalIndex = monitor.__originalIndex !== undefined ? monitor.__originalIndex : idx;
            const monitorType = monitor.type || 'UNKNOWN';
            
            html += `<tr data-index="${originalIndex}" data-type="${monitorType}">`;
            
            // Checkbox
            html += '<td class="checkbox-col"><input type="checkbox" class="mon-select" checked></td>';
            
            // Type badge
            html += `<td class="type-col"><span class="type-badge type-${monitorType.toLowerCase()}">${monitorType}</span></td>`;
            
            // Data columns from config
            columns.forEach(col => {
                const value = monitor[col.field] !== undefined ? monitor[col.field] : '';
                const displayValue = typeof value === 'object' ? JSON.stringify(value) : value;
                
                if (col.editable !== false) {
                    html += `<td class="editable-cell">
                        <input type="text" 
                            class="dynamic-table-input" 
                            data-field="${col.field}" 
                            value="${Utils.escapeHtml(displayValue)}"
                            placeholder="Enter ${col.label}">
                    </td>`;
                } else {
                    html += `<td class="readonly-cell">${Utils.escapeHtml(displayValue)}</td>`;
                }
            });
            
            // Lookup dropdowns
            html += this.buildLookupCell('location_profile_id', monitor.location_profile_id);
            html += this.buildLookupCell('notification_profile_id', monitor.notification_profile_id);
            html += this.buildLookupCell('user_group_ids', 
                Array.isArray(monitor.user_group_ids) ? monitor.user_group_ids[0] : monitor.user_group_ids);
            
            // Actions
            html += `<td class="action-col">
                <button class="btn-icon view-details-btn" data-index="${originalIndex}" title="View Full Details">
                    view
                </button>
            </td>`;
            
            html += '</tr>';
        });
        
        html += '</tbody>';
        return html;
    },
    
    /**
     * Builds lookup dropdown cell
     */
    buildLookupCell(fieldName, currentValue) {
        const lookupConfig = AstraConfig.LOOKUP_FIELDS[fieldName];
        if (!lookupConfig) {
            return '<td>-</td>';
        }
        
        const data = state.lookupData[lookupConfig.dataKey] || [];
        
        if (data.length === 0) {
            return `<td class="lookup-cell"><span class="no-data">No data</span></td>`;
        }
        
        let html = `<td class="lookup-cell">
            <select class="row-lookup-cell table-select-custom" data-lookup="${lookupConfig.dataKey}" data-field="${fieldName}">`;
        
        data.forEach(item => {
            const value = item[lookupConfig.valueField];
            const label = item[lookupConfig.labelField];
            const selected = String(value) === String(currentValue) ? 'selected' : '';
            html += `<option value="${Utils.escapeHtml(value)}" ${selected}>${Utils.escapeHtml(label)}</option>`;
        });
        
        html += '</select></td>';
        return html;
    },
    
    /**
     * Renders empty state
     */
    renderEmptyState() {
        return `
            <div class="empty-state">
                <div class="empty-icon">📭</div>
                <h3>No Monitors Found</h3>
                <p>No monitors were fetched from the source vendor. Please verify your credentials and try again.</p>
            </div>
        `;
    },
    
    /**
     * Attaches event listeners to rendered tables
     */
    attachTableEventListeners(wrapper) {
        // Global select/deselect all
        document.getElementById('selectAllGlobal')?.addEventListener('click', () => {
            wrapper.querySelectorAll('.mon-select').forEach(cb => cb.checked = true);
            wrapper.querySelectorAll('.table-select-all, .type-select-all').forEach(cb => cb.checked = true);
            this.updateGlobalCount();
        });
        
        document.getElementById('deselectAllGlobal')?.addEventListener('click', () => {
            wrapper.querySelectorAll('.mon-select').forEach(cb => cb.checked = false);
            wrapper.querySelectorAll('.table-select-all, .type-select-all').forEach(cb => cb.checked = false);
            this.updateGlobalCount();
        });
        
        // Collapse buttons
        wrapper.querySelectorAll('.collapse-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const section = e.currentTarget.closest('.monitor-type-section');
                const tableWrapper = section.querySelector('.type-table-wrapper');
                const isCollapsed = tableWrapper.style.display === 'none';
                
                tableWrapper.style.display = isCollapsed ? 'block' : 'none';
                e.currentTarget.querySelector('span').textContent = isCollapsed ? '▼' : '▶';
            });
        });
        
        // Type-level select all
        wrapper.querySelectorAll('.type-select-all').forEach(checkbox => {
            checkbox.addEventListener('change', (e) => {
                const section = e.target.closest('.monitor-type-section');
                const tableCheckbox = section.querySelector('.table-select-all');
                const rowCheckboxes = section.querySelectorAll('.mon-select');
                
                if (tableCheckbox) tableCheckbox.checked = e.target.checked;
                rowCheckboxes.forEach(cb => cb.checked = e.target.checked);
                
                this.updateGlobalCount();
            });
        });
        
        // Table-level select all
        wrapper.querySelectorAll('.table-select-all').forEach(checkbox => {
            checkbox.addEventListener('change', (e) => {
                const table = e.target.closest('table');
                const section = e.target.closest('.monitor-type-section');
                const rowCheckboxes = table.querySelectorAll('.mon-select');
                
                rowCheckboxes.forEach(cb => cb.checked = e.target.checked);
                
                // Sync type-level checkbox
                const typeCheckbox = section.querySelector('.type-select-all');
                if (typeCheckbox) typeCheckbox.checked = e.target.checked;
                
                this.updateGlobalCount();
            });
        });
        
        // Individual row checkboxes
        wrapper.querySelectorAll('.mon-select').forEach(checkbox => {
            checkbox.addEventListener('change', () => {
                this.updateGlobalCount();
            });
        });
        
        // View details buttons
		wrapper.querySelectorAll('.view-details-btn').forEach(btn => {
		    btn.addEventListener('click', (e) => {
		        const index = parseInt(e.currentTarget.dataset.index);
		        const monitor = state.fetchedData?.monitors?.[index];
		        if (monitor && window.AstraDetails) {
		            AstraDetails.open(monitor);
		        }
		    });
		});
    },
    
    /**
     * Updates the global selected count
     */
    updateGlobalCount() {
        const allSelected = document.querySelectorAll('.mon-select:checked').length;
        const countElement = document.getElementById('selectedCount');
        if (countElement) {
            countElement.textContent = allSelected;
        }
    },
    
    /**
     * Shows monitor details in a beautifully formatted modal
     */
    showMonitorDetails(index) {
		const monitor0 = state.fetchedData?.monitors?.[index];
		if (monitor0) AstraDetails.open(monitor0);
			
        if (!state.fetchedData || !state.fetchedData.monitors) {
            Utils.log('error', 'No fetched data available');
            alert('Monitor data not available. Please fetch monitors again.');
            return;
        }
        
        const monitor = state.fetchedData.monitors[index];
        if (!monitor) {
            Utils.log('error', 'Monitor not found at index:', index);
            alert('Monitor not found at index: ' + index);
            return;
        }
        
        Utils.log('debug', 'Showing details for monitor:', monitor);
        
        // Remove existing modal if present
        const existingModal = document.getElementById('monitorDetailsModal');
        if (existingModal) {
            existingModal.remove();
        }
        
        const monitorName = monitor.display_name || monitor.name || 'Monitor Details';
        const monitorType = monitor.type || 'UNKNOWN';
        const typeClass = monitorType.toLowerCase().replace(/[^a-z0-9]/g, '_');
        
        // Build formatted details HTML
        const detailsHTML = this.buildFormattedDetails(monitor);
        
        // Create modal element
        const modal = document.createElement('div');
        modal.id = 'monitorDetailsModal';
        modal.className = 'modal details-modal';
        modal.style.cssText = 'display:flex;align-items:center;justify-content:center;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.6);z-index:9999;';
        
        modal.innerHTML = `
            <div style="background:#fff;border-radius:12px;max-width:700px;width:90%;max-height:85vh;overflow:hidden;position:relative;box-shadow:0 20px 60px rgba(0,0,0,0.3);">
                <button id="closeDetailsBtn" style="position:absolute;top:12px;right:12px;background:#f0f0f0;border:none;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:20px;line-height:1;z-index:10;">&times;</button>
                <div style="padding:20px 24px;border-bottom:1px solid #e0e0e0;background:#1eb6d9;">
                    <h3 style="margin:0 0 8px 0;color:#fff;font-size:20px;">${Utils.escapeHtml(monitorName)}</h3>
                    <span style="display:inline-block;padding:4px 12px;background:rgba(255,255,255,0.2);color:#fff;border-radius:20px;font-size:12px;font-weight:600;">${Utils.escapeHtml(monitorType)}</span>
                </div>
                <div style="padding:20px 24px;max-height:60vh;overflow-y:auto;">
                    ${detailsHTML}
                </div>
            </div>
        `;
        
        document.body.appendChild(modal);
        
        // Close button click
        document.getElementById('closeDetailsBtn').onclick = function() {
            modal.remove();
        };
        
        // Click outside to close
        modal.onclick = function(e) {
            if (e.target === modal) {
                modal.remove();
            }
        };
        
        // ESC to close
        document.onkeydown = function(e) {
            if (e.key === 'Escape') {
                modal.remove();
            }
        };
    },
    
    /**
     * Builds formatted HTML for monitor details
     */
    buildFormattedDetails(monitor) {
        // Group fields by category
        const categories = {
            'Basic Information': ['display_name', 'type', 'website', 'host_name', 'domain_name'],
            'Connection Settings': ['http_method', 'port', 'use_ssl', 'timeout', 'response_type'],
            'Monitoring Configuration': ['check_frequency', 'threshold_profile_id', 'location_profile_id'],
            'Notifications': ['notification_profile_id', 'user_group_ids'],
            'Authentication': ['auth_method', 'auth_user', 'credential_profile_id'],
            'Advanced Settings': ['use_name_server', 'dns_host', 'search_keyword', 'match_case'],
            'Other Properties': [] // Catch-all for remaining fields
        };
        
        // Track which fields have been categorized
        const categorizedFields = new Set();
        Object.values(categories).forEach(fields => {
            fields.forEach(f => categorizedFields.add(f));
        });
        
        // Fields to always hide
        const hiddenFields = ['__originalIndex', '__idx'];
        
        // Add remaining fields to "Other Properties"
        Object.keys(monitor).forEach(key => {
            if (!categorizedFields.has(key) && !hiddenFields.includes(key)) {
                categories['Other Properties'].push(key);
            }
        });
        
        let html = '';
        
        Object.entries(categories).forEach(([categoryName, fields]) => {
            // Filter to only fields that exist in this monitor
            const existingFields = fields.filter(f => 
                monitor[f] !== undefined && 
                monitor[f] !== null && 
                monitor[f] !== '' &&
                !hiddenFields.includes(f)
            );
            
            if (existingFields.length === 0) return;
            
            html += `
                <div style="margin-bottom:20px;">
                    <h4 style="margin:0 0 12px 0;padding-bottom:8px;border-bottom:2px solid #667eea;color:#333;font-size:14px;text-transform:uppercase;letter-spacing:0.5px;">${categoryName}</h4>
                    <div style="display:grid;gap:8px;">
            `;
            
            existingFields.forEach(field => {
                const value = monitor[field];
                const formattedValue = this.formatDetailValue(field, value);
                const fieldLabel = Utils.formatFieldLabel(field);
               
                
                html += `
                    <div style="display:grid;grid-template-columns:24px 140px 1fr;align-items:start;padding:8px 12px;background:#f8f9fa;border-radius:6px;gap:8px;">
                        
                        <span style="font-weight:600;color:#555;font-size:13px;">${fieldLabel}</span>
                        <span style="color:#333;font-size:13px;word-break:break-word;">${formattedValue}</span>
                    </div>
                `;
            });
            
            html += `
                    </div>
                </div>
            `;
        });
        
        return html;
    },
    
    /**
     * Formats a detail value for display
     */
    formatDetailValue(field, value) {
        if (value === null || value === undefined) {
            return '<span class="value-empty">Not set</span>';
        }
        
        // Handle arrays
        if (Array.isArray(value)) {
            if (value.length === 0) {
                return '<span class="value-empty">Empty</span>';
            }
            return value.map(v => `<span class="value-tag">${Utils.escapeHtml(v)}</span>`).join(' ');
        }
        
        // Handle objects
        if (typeof value === 'object') {
            return `<code class="value-code">${Utils.escapeHtml(JSON.stringify(value))}</code>`;
        }
        
        // Handle booleans
        if (typeof value === 'boolean') {
            return value 
                ? '<span class="value-bool value-true">✓ Yes</span>' 
                : '<span class="value-bool value-false">✗ No</span>';
        }
        
        // Handle URLs
        if (typeof value === 'string' && (value.startsWith('http://') || value.startsWith('https://') || value.startsWith('wss://') || value.startsWith('ws://'))) {
            return `<a href="${Utils.escapeHtml(value)}" target="_blank" class="value-link">${Utils.escapeHtml(value)}</a>`;
        }
        
        // Handle frequency values
        if (field === 'check_frequency' && typeof value === 'number') {
            return `<span class="value-number">${value} minutes</span>`;
        }
        
        // Handle timeout values
        if (field === 'timeout' && typeof value === 'number') {
            return `<span class="value-number">${value} seconds</span>`;
        }
        
        // Handle port
        if (field === 'port' && typeof value === 'number') {
            return `<span class="value-number">:${value}</span>`;
        }
        
        // Lookup resolution for IDs
        if (field === 'location_profile_id' && state.lookupData.locations) {
            const loc = state.lookupData.locations.find(l => String(l.profile_id) === String(value));
            if (loc) {
                return `<span class="value-resolved">${Utils.escapeHtml(loc.profile_name)}</span> <span class="value-id">(${value})</span>`;
            }
        }
        
        if (field === 'notification_profile_id' && state.lookupData.notifications) {
            const notif = state.lookupData.notifications.find(n => String(n.profile_id) === String(value));
            if (notif) {
                return `<span class="value-resolved">${Utils.escapeHtml(notif.profile_name)}</span> <span class="value-id">(${value})</span>`;
            }
        }
        
        if (field === 'user_group_ids' && state.lookupData.groups) {
            const groupIds = Array.isArray(value) ? value : [value];
            const resolved = groupIds.map(gid => {
                const grp = state.lookupData.groups.find(g => String(g.user_group_id) === String(gid));
                return grp ? grp.display_name : gid;
            });
            return resolved.map(r => `<span class="value-tag">${Utils.escapeHtml(r)}</span>`).join(' ');
        }
        
        // Default string display
        return `<span class="value-text">${Utils.escapeHtml(value)}</span>`;
    },
    

};

// ============================================================================
// MIGRATION CONTROLLER
// ============================================================================
const MigrationController = {
    /**
     * Gets selected monitors for migration with all edits applied
     */
    getSelectedMonitors() {
        const selected = [];
        const rows = document.querySelectorAll('#monitorsTableWrapper tbody tr');
        
        rows.forEach(row => {
            const checkbox = row.querySelector('.mon-select');
            if (!checkbox || !checkbox.checked) return;
            
            const index = parseInt(row.dataset.index);
            if (!state.fetchedData || !state.fetchedData.monitors[index]) {
                Utils.log('warn', 'Monitor not found at index:', index);
                return;
            }
            
            // Clone the original monitor
            const monitor = Utils.deepClone(state.fetchedData.monitors[index]);
            
            // Apply all edits from input fields
            row.querySelectorAll('.dynamic-table-input').forEach(input => {
                const field = input.dataset.field;
                if (field) {
                    monitor[field] = input.value;
                }
            });
            
            // Apply lookup selections
            row.querySelectorAll('.row-lookup-cell').forEach(select => {
                const field = select.dataset.field;
                const value = select.value;
                
                if (field === 'user_group_ids') {
                    monitor[field] = [value];
                } else if (field) {
                    monitor[field] = value;
                }
            });
            
            // Remove internal tracking fields
            delete monitor.__originalIndex;
            delete monitor.__idx;
            
            selected.push(monitor);
        });
        
        Utils.log('info', `Total monitors selected for migration: ${selected.length}`);
        Utils.log('debug', 'Migration payload:', JSON.stringify(selected, null, 2));
        
        return selected;
    }
};

// ============================================================================
// UI CONTROLLER
// ============================================================================
const UIController = {
    elements: {},
    
    init() {
        this.cacheElements();
        this.attachEventListeners();
        this.updateStepDisplay();
        Utils.log('info', 'AstraMigrate Enterprise UI initialized');
    },
    
    cacheElements() {
        this.elements = {
            modal: document.getElementById('migrationModal'),
            startBtn: document.getElementById('startMigrationBtn'),
            nextBtn: document.getElementById('nextBtn'),
            backBtn: document.getElementById('backBtn'),
            closeModal: document.getElementById('closeModal'),
            progressFill: document.getElementById('progressFill')
        };
    },
    
    attachEventListeners() {
        // Start migration button
        this.elements.startBtn?.addEventListener('click', () => {
            this.elements.modal?.classList.add('active');
            state.currentStep = 1;
            this.updateStepDisplay();
        });
        
        // Close modal
        this.elements.closeModal?.addEventListener('click', () => {
            this.elements.modal?.classList.remove('active');
        });
        
        // Vendor selection
        document.querySelectorAll('.vendor-card').forEach(card => {
            card.addEventListener('click', () => {
                if (card.dataset.status === 'UnAvailable') return;
                
                document.querySelectorAll('.vendor-card').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
                state.selectedVendor = card.dataset.vendor;
                Utils.log('info', 'Selected vendor:', state.selectedVendor);
            });
        });
        
        // Next button
        this.elements.nextBtn?.addEventListener('click', () => this.handleNext());
        
        // Back button
        this.elements.backBtn?.addEventListener('click', () => {
            state.currentStep--;
            this.updateStepDisplay();
        });
    },
    
    async handleNext() {
        const btn = this.elements.nextBtn;
        const originalText = btn.textContent;
        
        try {
            btn.disabled = true;
            
            switch (state.currentStep) {
                case 1:
                    await this.handleStep1();
                    break;
                case 2:
                    await this.handleStep2();
                    break;
                case 3:
                    await this.handleStep3();
                    break;
                case 4:
                    await this.handleStep4();
                    break;
            }
            
            this.updateStepDisplay();
            
        } catch (error) {
            Utils.log('error', 'Step error:', error);
            alert('Error: ' + error.message);
        } finally {
            btn.disabled = false;
            btn.textContent = state.currentStep === 4 ? 'Migrate' : 'Next';
        }
    },
    
    async handleStep1() {
        this.elements.nextBtn.textContent = 'Authenticating...';
        
        const payload = {
            dc_region: document.getElementById('dcRegion')?.value || 'in',
            client_id: document.getElementById('clientId')?.value,
            client_secret: document.getElementById('clientSecret')?.value,
            refresh_token: document.getElementById('refreshToken')?.value
        };
        
        if (!payload.client_id || !payload.client_secret || !payload.refresh_token) {
            throw new Error('Please fill in all Site24x7 credentials');
        }
        
        Utils.log('info', 'Authenticating with Site24x7...', { dc_region: payload.dc_region });
        
        await ApiService.fetch('AuthSite24x7', payload);
        
        Utils.log('info', 'Site24x7 authentication successful');
        state.currentStep = 2;
    },
    
    async handleStep2() {
        if (!state.selectedVendor) {
            throw new Error('Please select a source vendor');
        }
        
        this.elements.nextBtn.textContent = 'Loading...';
        
        Utils.log('info', 'Getting credential requirements for:', state.selectedVendor);
        
        const requirements = await ApiService.fetch('getvendorname', { vendor: state.selectedVendor });
        
        // Build dynamic credentials form
        const container = document.getElementById('dynamicCredentials');
        container.innerHTML = `
            <div class="credentials-header">
                <h3>${state.selectedVendor.toUpperCase()} Credentials</h3>
                <p>Enter your ${state.selectedVendor} API credentials to fetch monitors</p>
            </div>
        `;
        
        requirements.forEach(key => {
            const label = key === 'domain' 
                ? `${state.selectedVendor.charAt(0).toUpperCase() + state.selectedVendor.slice(1)} Site (e.g. us5.datadoghq.com)` 
                : Utils.formatFieldLabel(key);
            
            const isSecret = key.toLowerCase().includes('key') || key.toLowerCase().includes('secret');
            
            container.innerHTML += `
                <div class="form-group">
                    <label class="form-label">${label}</label>
                    <input type="${isSecret ? 'password' : 'text'}" 
                           class="form-input vendor-input" 
                           id="${key}" 
                           placeholder="Enter ${label}"
                           autocomplete="off">
                </div>
            `;
        });
        
        state.currentStep = 3;
    },
    
    async handleStep3() {
        this.elements.nextBtn.textContent = 'Fetching Monitors...';
        
        const payload = { vendor: state.selectedVendor };
        document.querySelectorAll('.vendor-input').forEach(input => {
            payload[input.id] = input.value;
        });
        
        // Validate all fields are filled
        const emptyFields = Object.entries(payload)
            .filter(([key, value]) => key !== 'vendor' && !value)
            .map(([key]) => key);
        
        if (emptyFields.length > 0) {
            throw new Error(`Please fill in: ${emptyFields.join(', ')}`);
        }
        
        Utils.log('info', 'Fetching monitors from', state.selectedVendor);
        
        state.fetchedData = await ApiService.fetch('FetchMonitors', payload);
        
        Utils.log('info', 'Monitors fetched successfully:', {
            totalMonitors: state.fetchedData.monitors?.length || 0,
            locations: state.fetchedData.locations?.length || 0,
            notifications: state.fetchedData.notifications?.length || 0,
            groups: state.fetchedData.groups?.length || 0
        });
        
        // Render dynamic tables
        TableRenderer.renderAllTables(state.fetchedData);
        
        state.currentStep = 4;
    },
    
    async handleStep4() {
        const selected = MigrationController.getSelectedMonitors();
        
        if (selected.length === 0) {
            throw new Error('Please select at least one monitor to migrate');
        }
        
        this.elements.nextBtn.textContent = `Migrating ${selected.length} monitors...`;
        
        Utils.log('info', `Starting migration of ${selected.length} monitors`);
        
        await ApiService.fetch('MigrateAction', selected);
        
        Utils.log('info', 'Migration completed successfully');
        
        // Update summary
        const summary = document.getElementById('migrationSummary');
        if (summary) {
            summary.textContent = `Successfully migrated ${selected.length} monitor(s) to Site24x7.`;
        }
        
        state.currentStep = 5;
    },
    
    updateStepDisplay() {
        // Update step content visibility
        document.querySelectorAll('.step-content').forEach(step => {
            step.classList.remove('active');
        });
        
        const currentStepEl = document.getElementById(`step${state.currentStep}`);
        if (currentStepEl) {
            currentStepEl.classList.add('active');
        }
        
        // Update modal fullscreen for step 4
        if (state.currentStep === 4) {
            this.elements.modal?.classList.add('fullscreen');
        } else {
            this.elements.modal?.classList.remove('fullscreen');
        }
        
        // Update progress indicators
        document.querySelectorAll('.progress-step').forEach((step, idx) => {
            step.classList.toggle('active', idx + 1 === state.currentStep);
            step.classList.toggle('completed', idx + 1 < state.currentStep);
        });
        
        // Update progress bar
        const progressPercent = ((state.currentStep - 1) / 4) * 100;
        if (this.elements.progressFill) {
            this.elements.progressFill.style.width = `${progressPercent}%`;
        }
        
        // Update button visibility
        if (this.elements.backBtn) {
            this.elements.backBtn.style.display = 
                (state.currentStep === 1 || state.currentStep === 5) ? 'none' : 'block';
        }
        
        // Update next button text
        if (this.elements.nextBtn) {
            if (state.currentStep === 5) {
                this.elements.nextBtn.textContent = 'Done';
                this.elements.nextBtn.onclick = () => {
                    this.elements.modal?.classList.remove('active');
                    state.reset();
                };
            } else if (state.currentStep === 4) {
                this.elements.nextBtn.textContent = 'Migrate';
            } else {
                this.elements.nextBtn.textContent = 'Next';
            }
        }
        
        // Update modal title
        const titles = {
            1: 'Site24x7 Credentials',
            2: 'Select Source Vendor',
            3: `${state.selectedVendor?.toUpperCase() || 'Vendor'} Credentials`,
            4: 'Review & Migrate Monitors',
            5: 'Migration Complete'
        };
        
        const subtitles = {
            1: 'Enter your Site24x7 API credentials to begin migration',
            2: 'Choose the monitoring platform to migrate from',
            3: 'Enter your vendor API credentials',
            4: 'Review monitors and make any necessary changes before migration',
            5: 'Your monitors have been successfully migrated'
        };
        
        const modalTitle = document.getElementById('modalTitle');
        const modalSubtitle = document.getElementById('modalSubtitle');
        
        if (modalTitle) modalTitle.textContent = titles[state.currentStep] || '';
        if (modalSubtitle) modalSubtitle.textContent = subtitles[state.currentStep] || '';
    }
};



// ============================================================================
// INITIALIZATION
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
    UIController.init();
});


// ============================================================================
// ENTERPRISE DETAILS VIEWER (CLEAN)
// ============================================================================
(function () {
    const overlay = document.getElementById("detailsOverlay");
    const content = overlay?.querySelector(".details-content");
    const closeBtn = document.getElementById("detailsClose");

    if (!overlay || !content) return;

    let currentData = null;

    function groupByCategory(obj) {
        const categories = {};
        Object.keys(obj || {}).forEach((key) => {
            let category = "General";

            if (/url|endpoint|host|port|dns/i.test(key)) category = "Connection";
            else if (/timeout|interval|frequency|retry/i.test(key)) category = "Timing";
            else if (/status|enabled|active|state/i.test(key)) category = "Status";
            else if (/auth|token|key|secret|user|pass/i.test(key)) category = "Authentication";

            if (!categories[category]) categories[category] = {};
            categories[category][key] = obj[key];
        });
        return categories;
    }

    function createDetailItem(key, value) {
        const row = document.createElement("div");
        row.className = "detail-item";

        const icon = document.createElement("div");
        icon.className = "detail-icon";
        icon.textContent = "•";

        const label = document.createElement("div");
        label.className = "detail-label";
        label.textContent = key;

        const val = document.createElement("div");
        val.className = "detail-value";

        const input = document.createElement("input");
        input.className = "dynamic-table-input";
        input.value = value ?? "";

        input.addEventListener("input", () => {
            currentData[key] = input.value;
        });

        val.appendChild(input);
        row.appendChild(icon);
        row.appendChild(label);
        row.appendChild(val);

        return row;
    }

    function createCategory(title, fields) {
        const wrapper = document.createElement("div");
        wrapper.className = "details-category";

        const header = document.createElement("div");
        header.className = "category-title";
        header.textContent = title;

        const list = document.createElement("div");
        list.className = "details-list";

        Object.entries(fields).forEach(([k, v]) => {
            list.appendChild(createDetailItem(k, v));
        });

        header.style.cursor = "pointer";
        header.addEventListener("click", () => {
            list.style.display = list.style.display === "none" ? "flex" : "none";
        });

        wrapper.appendChild(header);
        wrapper.appendChild(list);
        return wrapper;
    }

    function renderDetails(data) {
        currentData = { ...data };
        content.innerHTML = "";

        const body = document.createElement("div");
        body.className = "details-body";

        const categoriesWrap = document.createElement("div");
        categoriesWrap.className = "details-categories";

        const grouped = groupByCategory(currentData);
        Object.entries(grouped).forEach(([title, fields]) => {
            categoriesWrap.appendChild(createCategory(title, fields));
        });

        const actions = document.createElement("div");
        actions.style.display = "flex";
        actions.style.gap = "10px";
        actions.style.marginTop = "16px";

        const rawBtn = document.createElement("button");
        rawBtn.className = "btn-secondary";
        rawBtn.textContent = "Raw JSON";

        const downloadBtn = document.createElement("button");
        downloadBtn.className = "btn-primary";
        downloadBtn.textContent = "Download JSON";

        const rawPre = document.createElement("pre");
        rawPre.style.display = "none";
        rawPre.style.whiteSpace = "pre-wrap";
        rawPre.style.marginTop = "12px";

        rawBtn.addEventListener("click", () => {
            rawPre.style.display = rawPre.style.display === "none" ? "block" : "none";
            rawPre.textContent = JSON.stringify(currentData, null, 2);
        });

        downloadBtn.addEventListener("click", () => {
            const blob = new Blob([JSON.stringify(currentData, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "monitor.json";
            a.click();
            URL.revokeObjectURL(url);
        });

        actions.appendChild(rawBtn);
        actions.appendChild(downloadBtn);

        body.appendChild(categoriesWrap);
        body.appendChild(actions);
        body.appendChild(rawPre);

        content.appendChild(body);
        overlay.classList.add("active");
    }

    function close() {
        overlay.classList.remove("active");
    }

    closeBtn?.addEventListener("click", close);

    window.AstraDetails = { open: renderDetails, close };
})();


// Expose for debugging
window.AstraDebug = {
    state,
    config: AstraConfig,
    getSelected: () => MigrationController.getSelectedMonitors(),
    getLookupData: () => state.lookupData
};
