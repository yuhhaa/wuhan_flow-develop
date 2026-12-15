# 冷热请求统一排队试验

独立 D 构建完成了八个镜头。读取建筑筛选后前往拾取测试点，等待源就绪 45 秒超时，程序以退出码 1 结束。该次 JSON 没有 `complete: true`。原生 VectorTileSource 会在同一 tile 的载入完成路径中重新调用 loadTile 处理 reloadPromise。包裹所有请求的全局双槽队列会改变重载的调度顺序，超时的唯一原因尚未单独证明。

本方案退出选型。镜头读数仅供定位，十轮切换及十分钟播放均不能用这次试验验收。源代码副本在 `private/lod1-memory-before/queue-trial/`，独立构建在 `tmp/lod1-memory-queued/`。
