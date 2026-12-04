import { describe, it, expect } from "vitest";

import { stripOrigin } from "@/lib/url";

describe("stripOrigin", () => {
  it("剥离完整 URL 的 scheme + host:port,保留 path+query+hash", () => {
    expect(stripOrigin("http://192.168.1.5:8080/api/users?id=1")).toBe("/api/users?id=1");
  });

  it("剥离 https URL 的 host", () => {
    expect(stripOrigin("https://api.example.com/x")).toBe("/x");
  });

  it("保留 hash", () => {
    expect(stripOrigin("https://api.example.com/x#frag")).toBe("/x#frag");
  });

  it("相对路径原样返回", () => {
    expect(stripOrigin("/api/users")).toBe("/api/users");
  });

  it("协议相对 URL 不动", () => {
    // 这种情况其实是 "//host/path" — 我们保守不动它(没有 scheme 也没明确语义)
    expect(stripOrigin("//host/path")).toBe("//host/path");
  });

  it("空串原样返回", () => {
    expect(stripOrigin("")).toBe("");
  });

  it("无法解析的字符串原样返回", () => {
    expect(stripOrigin("not a url with spaces")).toBe("not a url with spaces");
  });
});
