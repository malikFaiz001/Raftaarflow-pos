// src/config/localConfig.example.js
/**
 * Local Developer API Configuration Example
 * 
 * Copy this file to `src/config/localConfig.js` (which is git-ignored) to configure
 * your local backend host IP when testing on a physical Android or iOS device.
 * 
 * Example:
 * module.exports = {
 *   API_BASE_URL: 'http://192.168.1.100:8000',
 * };
 */

module.exports = {
  API_BASE_URL: null, // Set to your workstation's LAN IP e.g. 'http://192.168.X.X:8000'
};
