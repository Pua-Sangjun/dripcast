import * as WebBrowser from "expo-web-browser";

const SITE = "https://dripcast-app.vercel.app";

export const openTerms = () => WebBrowser.openBrowserAsync(`${SITE}/terms`).catch(() => {});
export const openPrivacy = () => WebBrowser.openBrowserAsync(`${SITE}/privacy`).catch(() => {});
