# HealthScope · 中国居民运动健康

面向中国居民运动健康数据的交互式可视分析原型，将公开群体统计、体质评分标准与模拟个人活动记录放在同一个工作台中。

当前是纯前端项目，使用 React 19、TypeScript、Vite、D3 和 Zustand。D3 计算比例尺、地理路径等，React 渲染 SVG；页面从 `public/data/` 加载本地 JSON，无需后端、数据库或 API Key。

## 快速开始

使用 **Node.js 24.x** 和 **pnpm 11.25.0**（版本固定在 `package.json`），Python 仅在重建数据时需要。已使用 pnpm 管理依赖，请提交并保留 `pnpm-lock.yaml`。

```sh
# 已安装 nvm 时可用；其他方式安装 Node.js 24.x 也可以
nvm install
nvm use

# 如果本机尚未安装 pnpm
npm install --global pnpm@11.25.0

pnpm install --frozen-lockfile
pnpm dev
```

打开终端显示的本地地址，默认是 `http://127.0.0.1:5173`。退出服务按 `Ctrl+C`。

```sh
pnpm typecheck  # TypeScript 类型和未使用变量检查
pnpm build      # 类型检查并生成 dist/
pnpm preview    # 本地预览生产构建，默认端口 4173
```

首次安装和 GitHub Actions 安装依赖需要联网；安装完成后，页面运行和数据重建都使用仓库内的文件。

## 当前功能

- **地区观察**：运动参与、活动不足、体质达标三个主题；地图、排名、运动参与结构，性别与指标切换、地区多选和置信区间。
- **时间比较**：城乡两期差异、全国运动参与历史点、同口径体质历轮变化。
- **体质变化与对照**：2020/2025 年年龄与性别均值变化矩阵，肺活量、体脂率、握力对照，模拟个人测值及 2023 年标准单项评分。
- **个人活动**：六个模拟案例、八周活动记录，周刷选、日期区间、两种活动统计口径、力量天数、日历及活动明细。
- 数据来源面板、读取失败重试和窄屏视图切换。刷新页面会重置选择，当前没有持久化存储。

地区图显示来源公布的大区统计，省界用于定位。各图保留自己的年份与人群范围，地区选择只用于地区内部比较，不会自动筛选全国均值或个人记录。个人记录全部为模拟数据；标准单项分不代表全国百分位。

## 代码结构

```text
src/
  App.tsx                     页面布局、加载状态、来源面板与重置
  data.ts                     JSON 加载入口
  types.ts                    前端使用的数据类型
  store.ts                    跨面板选择状态（Zustand）
  metrics.ts                  日期、周统计、体测和评分规则查询
  styles.css                  全局样式与响应式布局
  components/
    RegionPanel.tsx           地区观察与 ContextTrend 时间比较
    BodyPanel.tsx             群体体质变化与三项对照
    PersonalComparison.tsx    个人体质标准与趋势对照
    IndividualPanel.tsx       个人周统计、日历、活动明细
    ChartTooltip.tsx          共用浮层和 SVG 坐标转换
public/data/                  页面加载的数据、标准与地图
scripts/preprocess/           数据整理和模拟案例生成脚本
data/                        原始来源、CSV、来源清单与校验结果
docs/                         设计、数据复核和模拟案例说明
.github/workflows/ci.yml       类型、构建与数据一致性检查
```

每个主要面板的 CSS 与组件放在一起。`public/data/` 中还保留了覆盖矩阵、指标字典、关联记录和活动标准等资料；部分目前不直接由页面加载，但用于数据复核、案例生成或后续开发。

## 数据重建

仓库已经包含可运行的 JSON 和原始材料，接手界面开发无需先重建数据。需要修改数据时，使用 **Python 3.11+**；两个脚本仅依赖 Python 标准库，无需安装第三方包。

```sh
pnpm data:population   # 从仓库内原始材料和脚本录入值重建群体数据、标准与校验报告
pnpm data:individuals  # 基于群体数据和标准重建固定种子的模拟案例
pnpm data:build        # 按上述顺序执行
```

也可以直接运行：

```sh
python3 scripts/preprocess/build_data.py
python3 scripts/preprocess/generate_individuals.py
```

这些命令会覆盖相应的 `public/data/` 和 `data/` 生成文件，并运行脚本内置断言；不会重新抓取网上数据。修改生成逻辑后，请同时提交脚本、生成数据和相应来源说明。底图单独保存在 `public/data/geography/`，不由这两个脚本生成。

| 文档 | 用途 |
| --- | --- |
| [开发设计](docs/DESIGN.md) | 分析目标与整体设计，含尚未实现的计划；当前功能以源码与本 README 为准 |
| [数据复核](docs/DATA_AUDIT.md) | 来源、年份、人群、覆盖范围及已知来源问题 |
| [模拟案例](docs/SYNTHETIC_DATA.md) | 生成规则、六个案例与验证情境 |
| [来源清单](data/source_manifest.json) | 原始来源链接与附件信息 |
| [地图来源](public/data/geography/map_source.json) | 底图下载地址与校验信息 |
