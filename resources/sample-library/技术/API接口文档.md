# KuraDocs API 接口文档（内部同步服务）

Base URL: `http://127.0.0.1:8787/api/v1`

所有接口返回 JSON。除 `/health` 外，需要携带 `Authorization: Bearer <token>`。

## 鉴权

| Header | 说明 |
| --- | --- |
| Authorization | Bearer token，有效期 24 小时 |
| X-Client-Version | 客户端版本，便于兼容处理 |

## 文档列表

`GET /documents?limit=50&cursor=`

响应示例：

```json
{
  "items": [
    {"id": "doc_01", "name": "合同.pdf", "tags": ["合同", "2024"], "updated_at": 1710000000}
  ],
  "next_cursor": "eyJpZCI6ImRvY18wMSJ9"
}
```

## 更新标签

`PATCH /documents/{id}/tags`

```json
{"tags": ["合同", "风险审查"]}
```

服务端会做去重和长度校验；标签不会写回原始文件，只更新数据库关联。

## 全文搜索

`GET /search?q=押金`

搜索范围包括文件名、标签和正文摘要。结果按相关度与最近打开时间加权。

### 错误码

- `401` token 无效或过期
- `404` 文档不存在
- `409` 标签名冲突
- `429` 请求频率过高，响应头包含 `Retry-After`

> 数据库使用 WAL 模式，写操作串行化。索引服务不可用时应降级为文件名搜索，而不是阻塞上传。
