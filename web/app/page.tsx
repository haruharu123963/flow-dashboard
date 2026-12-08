import data from '../data/dashboard.json'
import type { Dashboard as DashboardData } from '../lib/logic'
import Dashboard from './Dashboard'

// サーバー側（ビルドのとき）で、Python が書き出した指標を読む。画面に渡すのは数字だけ
export default function Page() {
  return <Dashboard data={data as unknown as DashboardData} />
}
