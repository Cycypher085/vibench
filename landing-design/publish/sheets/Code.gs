/**
 * Vibench 问卷答卷镜像：把调查站导出的两张表原样写进本表格的「答卷」「选项」两个标签页。
 * 这里不做任何数据变换，列、选项文字和公式防护都在 Worker 一侧完成。
 *
 * 脚本属性（项目设置 → 脚本属性）：
 *   EXPORT_URL    接口地址，例如 https://vibench.dev/survey/export
 *   EXPORT_TOKEN  令牌原文（64 位小写十六进制）
 * 使用说明见同目录 README.md。
 */

var TABS = ['答卷', '选项'];
var STATUS_KEY = 'LAST_SYNC';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Vibench')
    .addItem('立即同步', 'syncNow')
    .addItem('建立每小时同步', 'installHourlyTrigger')
    .addToUi();
}

// 带令牌请求接口。非 200 一律抛错，调用方不会拿到半份数据。
function fetchExport() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('EXPORT_URL');
  var token = props.getProperty('EXPORT_TOKEN');
  if (!url || !token) throw new Error('缺少脚本属性 EXPORT_URL 或 EXPORT_TOKEN');
  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: '{}',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
  });
  var code = response.getResponseCode();
  if (code !== 200) throw new Error('接口返回 ' + code + '，表格内容未改动');
  var body = JSON.parse(response.getContentText());
  if (body.version !== 1) throw new Error('接口版本 ' + body.version + ' 不认识，表格内容未改动');
  var names = body.tabs.map(function (t) {
    return t.name;
  });
  if (names.join() !== TABS.join()) throw new Error('接口返回的标签页是 ' + names.join('、') + '，表格内容未改动');
  return body;
}

// 清空后重写一个标签页：先设成纯文本，再写入。别的标签页不碰。
function writeTab(spreadsheet, tab, stamp) {
  var sheet = spreadsheet.getSheetByName(tab.name) || spreadsheet.insertSheet(tab.name);
  sheet.clear();
  var rows = tab.rows;
  var width = rows[0].length;
  var range = sheet.getRange(1, 1, rows.length, width);
  range.setNumberFormat('@');
  range.setValues(rows);
  sheet.setFrozenRows(1);
  range.getCell(1, 1).setNote('最后同步：' + stamp + '（UTC）。本页由脚本整页重写，请勿在这里手改。');
}

function syncNow() {
  var body = fetchExport();
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = body.generatedAt;
  body.tabs.forEach(function (tab) {
    writeTab(spreadsheet, tab, stamp);
  });
  PropertiesService.getScriptProperties().setProperty(STATUS_KEY, stamp);
  spreadsheet.toast('已同步，数据生成于 ' + stamp, 'Vibench', 5);
}

function installHourlyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncNow') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncNow').timeBased().everyHours(1).create();
  SpreadsheetApp.getActiveSpreadsheet().toast('已建立每小时同步', 'Vibench', 5);
}
