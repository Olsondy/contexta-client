# Contexta 学习语境

该语境定义 Contexta 客户端在账户、内容与短训练闭环中需要稳定使用的领域语言。实现方式、接口形状和技术取舍分别由代码、规格与 ADR 维护。

## Language

### 账户与数据归属

**Learner Account**:
由一个正式身份渠道创建或恢复的学习账户；P0 中微信与 QQ 各自拥有独立的 Learner Account，学习事实不互通。
_Avoid_: Canonical Account、合并账户、用户（表示账户边界时）

**Unauthenticated State**:
尚未建立正式账户会话的客户端状态。只允许登录、协议、静态产品说明和设备级设置，不拥有学习事实，也不是 Learner Account。
_Avoid_: 本地访客、匿名账户、临时 Learner Account、游客账号

### 发布内容

**词库**:
供学习者浏览的词本集合；学习者从中选择词本，不切换词库。
_Avoid_: 当前词库（指当前学习的词本时）

**Wordbook**:
词库中供学习者选择和切换的词本，是面向学习组织与发布的稳定词条集合，可承载不同学习用途；雅思与托福只是现有方向示例，备考不决定 Wordbook 的合法性或产品范围。
_Avoid_: 题库、官方词库、Release

**Wordbook Release**:
一个 Wordbook 的不可变发布版本；激活新版本不改写历史版本，也不撤销既有完成事实。
_Avoid_: Wordbook、当前题库、Revision

**Release Item**:
Wordbook Release 中绑定一个 Word 与冻结学习内容的有序成员。
_Avoid_: Wordbook Member、当前 Word Revision、Training Session Item

**词卡阅读**:
一个 Word 在词卡背面展示的唯一一份经审核双语阅读内容；它不属于任何练习题的作答语境。
_Avoid_: 词卡例句、题目语境、共享题目材料

**题目语境**:
一道练习题自身携带、用于理解并回答该题的双语内容；不同题目各自拥有独立语境。
_Avoid_: 词卡阅读、全词共享语境

**Release Revocation**:
针对 Active Wordbook Release 的不可逆紧急安全动作；吊销后不得继续取得或使用练习题内容。
_Avoid_: 普通停用、回滚、Wordbook 归档

**Wordbook Tombstone**:
为已有学习历史者保留的不可用 Wordbook 历史入口，只表达历史存在和安全只读词汇信息。
_Avoid_: 可恢复 Wordbook、缓存内容页、遮罩题目

### 学习闭环

**Current Wordbook**:
学习者当前选择的 Wordbook；它决定默认浏览上下文，但不会自动开始 Training Session。
_Avoid_: 当前 Session、自动续学目标

**Training Session**:
Learner Account 在一个 Wordbook 中针对一个 Word 发起的一次 `practice` 或 `review` 练习尝试；同一 Word 只保留一个进行中 Session，不同 Word 可以并行。
_Avoid_: Client Session、跨词训练批次、自动续学路由

**Learning Event**:
Training Session 中一次被接受的 answer、reveal 或 skip 事实；它不是分析埋点，也不由客户端声明答案是否正确。
_Avoid_: 埋点事件、客户端正确性、可变进度

**Word Completion**:
在一个明确 Wordbook 中完成某个 Word 基础题组后形成的稳定事实；内容换版或后续重练不撤销它。
_Avoid_: 单题完成、Session 当前页、跨词本全局完成

**Needs Review**:
在一个 Wordbook 和当前 Word Revision 下仍需巩固的具体题目集合；错误或 reveal 可以加入，skip 不会加入。
_Avoid_: Skip、历史错误次数、全局 Word 掌握度

**Word Learning State**:
在明确 Wordbook 与 Release Item 上的当前单词学习投影，汇总可恢复练习、完成、待复习和内容更新状态。
_Avoid_: 聚合 Learning State、按钮文案、新 Training Session

**每日题数目标**:
学习者可选设置的每日有效练习题数；答对、答错和查看答案计入，暂放不计，新学与复习共用同一目标。
_Avoid_: 签到、强制学习计划、完整题组数量

**每日三项目标**:
由每日有效题数、练习时间与完成练习词数共同组成的目标；三项均满足才整体达成，可分别调整数值或整套关闭。它与已有每日题数目标是不同的目标口径。
_Avoid_: 强制学习时长、单题数达标、练习访问门槛

**完成练习词数**:
一个业务日内完整完成新学或复习题组的不同单词数；同词重练或跨词本完成只计一次。
_Avoid_: 首次完成词数、累计 Word Completion、答题次数

**每日目标首次达成**:
账户在一个业务日首次满足已开启的三项目标的事实，区分练习、调整目标或重新开启导致的达成；后续提高或关闭目标不撤销该事实。
_Avoid_: 当前三项阈值状态、题数达标勋章、练习日

**练习日**:
学习者在 Asia/Shanghai 的一个自然日内完成至少一个完整 `practice` 或 `review` Training Session 的事实；连续练习天数由这些日期推导。
_Avoid_: 单题作答日、签到日、目标达标日

**XP**:
随有效练习累积、不可消费的成长值；等级呈现积累并解锁已拥有伙伴的进阶形象，不提供学习功能加成。
_Avoid_: 积分、余额、记忆强度

**积分**:
首次完成一个 `(账户, Wordbook, Word)` 基础题组时获得、只用于兑换伙伴的账户余额；复习和重练不重复发放。
_Avoid_: XP、学习访问资格、词本解锁条件

**勋章**:
Learner Account 达到特定里程碑后获得的永久纪念，每种只获得一次，跨 Wordbook 保留；包括学习里程碑与账户欢迎，不消耗积分，也不提供学习功能加成。
_Avoid_: 等级标记、积分商品、学习访问资格

**伙伴**:
学习者永久拥有、可随时切换的陪伴形象，分动物、食物、物件三类；唯一的免费伙伴 Timi 在首次引导最后一张“你的练习伙伴”卡点主按钮时领取（失败时由服务端补领），其他伙伴（含 Sunny）以积分兑换。伙伴名与形态名按服务端返回的英文显示，周围文案仍为中文。停止练习不改变所有权。
_Avoid_: 宠物、装扮、消耗品、喂养义务、学习门槛

**进阶形象**:
已拥有伙伴的另一种外观（如配色或升级造型），只在账户等级达到注册门槛后解锁，不能用积分兑换，只改变外观。
_Avoid_: 伙伴等级、积分商品、功能加成

**Bookmark**:
以 Word 为唯一维度保存的收藏关系，并携带最近收藏时的 Wordbook 上下文用于后续入口选择。
_Avoid_: Wordbook-Word 复合收藏、重复收藏记录
