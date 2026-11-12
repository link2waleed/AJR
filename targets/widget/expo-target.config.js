/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = config => ({
  type: "widget",
  icon: "../../assets/icon.png",
  bundleId: "com.my.AJR.widgetv2",
  entitlements: {
    "com.apple.security.application-groups": ["group.team886wd44fqb.ajr.app"],
  },
});