# 财报质量候选 — 使用和发布边界

入口 `/finance/earnings-quality`，也可从金融实验室的财报解读进入。已有
`finance.earnings-interpretation` 权限才能访问页面和POST接口。无新的授权
捷径或环境绕过。接口使用现有账号限流，成功使用通过现有usage_events审计，
不记录财务输入正文；审计失败返回503，不声称操作成功。候选结果不会写入旧版
不可变运行表，以免污染其版本合同。用户可下载本次输入/输出/摘要证据。

## 可验证的改进

- Apple FY2024/FY2023官方年报人工核对样本，独立答案与实际计算并排。
- 合成CFO18/NI12历史错误回归，明确不等同原始完整模型任务重跑。
- 有来源输入可以修改；不再匹配冻结题目就不套用标准答案/质量评分。
- 现金转化、净利率、变动、数值Thesis条件和不可比原因均由共享代码生成。
- SEC Companyfacts文件在浏览器本地转换，原文件不发送服务器；运行时只发送
  提取的事实包。必须指定CIK、accession、截至日与完整年度范围。
- 14项未开放研究能力仍保持未开放；没有新的模型服务或调用费用。

## 测试

Node22.23.1，`portal-v2` 下：

```sh
npm test -- --run tests/earnings-quality
node tests/earnings-quality/browser.verify.mjs
npm run build
```

浏览器测试运行真实组件和内核，仅模拟账号/HTTP边界。不能当成真实生产鉴权、
数据库审计写入或liveSEC抽取证明。首次预览和生产发布必须另核对这些外部边界。

## 固定来源

`lib/earnings-quality/vendor/manifest.json`记录Catalog提交及文件SHA256。Model和
Alpha使用完全相同的摘要。更新必须从Catalog同步并重新测试，不直接改vendor。
如需回滚，回退本候选页面/API/入口即可；旧财报内核与数据库没有被覆盖。

当前还缺：实时抽取、人审研报、不同Skill同题LLM对比和候选运行持久化。不要
把46项确定性回归说成46家公司或投研质量GA。社区评测方法见随包`METHOD.md`。
