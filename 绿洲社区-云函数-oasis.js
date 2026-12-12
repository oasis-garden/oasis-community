/* 绿洲社区 · Bmob 云函数（方法名必须叫 oasis）
   作用：把"谁有权做什么"的判断放到服务端，客户端无法伪造。
   部署：Bmob 控制台 → 云函数 → 添加方法 → 方法名填 oasis → 粘贴本文件全部内容 → 保存发布 */

function onRequest(request, response, modules) {
  var db = modules.oData;
  var b = request.body || {};
  var act = b.action || "";
  var token = b.token || "";

  function out(o) { response.send(JSON.stringify(o)); }

  function findMe(cb) {
    if (!token) { cb(null); return; }
    db.find({ table: "_User", where: { sessionToken: token }, keys: "objectId,username" }, function (err, data) {
      var arr = [];
      try { arr = (JSON.parse(data).results) || []; } catch (e) { arr = []; }
      cb(arr.length ? arr[0] : null);
    });
  }

  function roleOf(uid, cb) {
    db.find({ table: "Role", where: { uid: uid }, keys: "role" }, function (err, data) {
      var arr = [];
      try { arr = (JSON.parse(data).results) || []; } catch (e) { arr = []; }
      cb(arr.length ? (arr[0].role || "user") : "user");
    });
  }

  function guard(needAdmin, cb) {
    findMe(function (u) {
      if (!u) { out({ ok: false, code: "noauth", msg: "请先登录" }); return; }
      roleOf(u.objectId, function (role) {
        if (role === "ban") { out({ ok: false, code: "banned", msg: "账号已被管理员封禁" }); return; }
        if (needAdmin && role !== "admin") { out({ ok: false, code: "notadmin", msg: "只有管理员能操作" }); return; }
        cb(u, role);
      });
    });
  }

  /* 发帖：默认直接公开，status 由服务端决定，不接受客户端传值 */
  if (act === "publish") {
    guard(false, function (u) {
      if (!b.title || String(b.title).length < 4) { out({ ok: false, code: "bad", msg: "标题至少 4 个字" }); return; }
      db.insert({
        table: "Post",
        data: {
          uid: u.objectId, nick: u.username, title: String(b.title),
          body: String(b.body || ""), tag: String(b.tag || "随手记"), status: "ok"
        }
      }, function (err, data) {
        if (err) { out({ ok: false, msg: String(err) }); return; }
        var id = "";
        try { id = JSON.parse(data).objectId; } catch (e) { id = ""; }
        out({ ok: true, id: id });
      });
    });
    return;
  }

  /* 评论 */
  if (act === "comment") {
    guard(false, function (u) {
      db.insert({
        table: "Comment",
        data: { postId: String(b.postId), uid: u.objectId, nick: u.username, body: String(b.body || "") }
      }, function (err, data) {
        if (err) { out({ ok: false, msg: String(err) }); return; }
        out({ ok: true });
      });
    });
    return;
  }

  /* 审核通过 */
  if (act === "approve") {
    guard(true, function (u) {
      db.update({ table: "Post", objectId: b.postId, data: { status: "ok" } }, function (err) {
        out({ ok: !err, msg: err ? String(err) : "" });
      });
    });
    return;
  }

  /* 置顶 / 取消置顶 */
  if (act === "top") {
    guard(true, function (u) {
      db.update({ table: "Post", objectId: b.postId, data: { top: !!b.top } }, function (err) {
        out({ ok: !err, msg: err ? String(err) : "" });
      });
    });
    return;
  }

  /* 删帖：连同点赞与评论一起清理 */
  if (act === "delPost") {
    guard(true, function (u) {
      var pid = String(b.postId);
      db.find({ table: "Like", where: { postId: pid }, limit: 200 }, function (e1, d1) {
        var likes = [];
        try { likes = JSON.parse(d1).results || []; } catch (e) { likes = []; }
        db.find({ table: "Comment", where: { postId: pid }, limit: 200 }, function (e2, d2) {
          var cmts = [];
          try { cmts = JSON.parse(d2).results || []; } catch (e) { cmts = []; }
          for (var i = 0; i < likes.length; i++) { db.remove({ table: "Like", objectId: likes[i].objectId }, function () {}); }
          for (var j = 0; j < cmts.length; j++) { db.remove({ table: "Comment", objectId: cmts[j].objectId }, function () {}); }
          db.remove({ table: "Post", objectId: pid }, function (err) {
            out({ ok: !err, msg: err ? String(err) : "" });
          });
        });
      });
    });
    return;
  }

  /* 删评论 */
  if (act === "delComment") {
    guard(true, function (u) {
      db.remove({ table: "Comment", objectId: b.commentId }, function (err) {
        out({ ok: !err, msg: err ? String(err) : "" });
      });
    });
    return;
  }

  /* 设置身份：admin / user / ban */
  if (act === "setRole") {
    guard(true, function (u) {
      var target = String(b.uid);
      var role = String(b.role || "user");
      if (target === u.objectId && role !== "admin") { out({ ok: false, msg: "不能降级自己" }); return; }
      db.find({ table: "Role", where: { uid: target }, keys: "objectId" }, function (err, data) {
        var arr = [];
        try { arr = (JSON.parse(data).results) || []; } catch (e) { arr = []; }
        if (arr.length) {
          db.update({ table: "Role", objectId: arr[0].objectId, data: { role: role, name: String(b.name || "") } }, function (e2) {
            out({ ok: !e2, msg: e2 ? String(e2) : "" });
          });
        } else {
          db.insert({ table: "Role", data: { uid: target, role: role, name: String(b.name || "") } }, function (e3) {
            out({ ok: !e3, msg: e3 ? String(e3) : "" });
          });
        }
      });
    });
    return;
  }

  out({ ok: false, msg: "未知操作: " + act });
}
