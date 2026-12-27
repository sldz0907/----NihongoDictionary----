using Kotoba.Tests;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Hosting;
// Isolated test executable only: production API never accepts test credentials.
var fixture=new PostgresFixture();
await fixture.InitializeAsync();
try{
    await using var server=fixture.Factory.WithWebHostBuilder(b=>b.UseContentRoot(Path.GetFullPath(args[0])));
    server.UseKestrel(o=>o.ListenLocalhost(5190,listen=>listen.UseHttps()));
    using var client=server.CreateClient(new WebApplicationFactoryClientOptions{BaseAddress=new Uri("https://localhost:5190")});
    Console.WriteLine("Isolated browser test API ready on localhost:5190");
    var done=new TaskCompletionSource();Console.CancelKeyPress+=(s,e)=>{e.Cancel=true;done.TrySetResult();};await done.Task;
}finally{await fixture.DisposeAsync();}
