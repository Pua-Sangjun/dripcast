// 이용약관·개인정보처리방침 (홈페이지 site/ 에 있는 문서를 앱 안 브라우저로 열기)
import * as WebBrowser from "expo-web-browser";

const SITE = "https://dripcast-app.vercel.app";

export const openTerms = () => WebBrowser.openBrowserAsync(`${SITE}/terms`).catch(() => {});
export const openPrivacy = () => WebBrowser.openBrowserAsync(`${SITE}/privacy`).catch(() => {});
