/**
 * Mar3y Poultry Farm ERP v3 — Google Apps Script Cloud Backup Endpoint
 * Deploy as Web App: Execute as "Me", Who has access: "Anyone"
 * Returns verifiable JSON { ok: true, checksum, savedAt } (fixes v2 no-cors blind-success bug).
 */
var BACKUP_FILE = 'Mar3y_Poultry_Farm_ERP_v3_Latest.json';
var HISTORY_FOLDER = 'Mar3y_ERP_v3_Backup_History';

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '';
    if (!raw) return jsonOut({ ok: false, error: 'Empty payload' });
    var parsed = JSON.parse(raw);
    var dataObj = parsed.data || parsed;
    if (!dataObj || !Array.isArray(dataObj.cycles)) {
      return jsonOut({ ok: false, error: 'Invalid Mar3y ERP database structure' });
    }

    var root = DriveApp.getRootFolder();
    var files = root.getFilesByName(BACKUP_FILE);
    var serialized = JSON.stringify(parsed);

    // Save versioned snapshot before overwriting latest
    var histFolders = root.getFoldersByName(HISTORY_FOLDER);
    var histFolder = histFolders.hasNext() ? histFolders.next() : root.createFolder(HISTORY_FOLDER);
    if (files.hasNext()) {
      var existing = files.next();
      var stamp = Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-MM-dd_HH-mm-ss');
      histFolder.createFile('Backup_' + stamp + '.json', existing.getBlob().getDataAsString(), MimeType.PLAIN_TEXT);
      existing.setContent(serialized);
    } else {
      root.createFile(BACKUP_FILE, serialized, MimeType.PLAIN_TEXT);
    }

    return jsonOut({
      ok: true,
      checksum: parsed.checksum || 'OK',
      savedAt: parsed.savedAt || Date.now(),
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doGet(e) {
  try {
    var root = DriveApp.getRootFolder();
    var files = root.getFilesByName(BACKUP_FILE);
    if (!files.hasNext()) {
      return jsonOut({ ok: false, error: 'No backup found on Google Drive' });
    }
    var content = files.next().getBlob().getDataAsString();
    return ContentService.createTextOutput(content).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
