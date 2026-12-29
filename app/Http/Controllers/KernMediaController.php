<?php

namespace App\Http\Controllers;

use App\Domain\Media\ImageProcessor;
use App\Domain\Media\MediaRepository;
use App\Domain\Media\MediaLimits;
use InvalidArgumentException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

final class KernMediaController extends Controller
{
    public function __construct(private readonly MediaRepository $media) {}

    public function index(Request $request): JsonResponse
    {
        Gate::authorize('kern.view-media');
        $limits=$this->uploadLimits();
        $input=$request->validate([
            'q'=>['sometimes','nullable','string','max:120'],
            'status'=>['sometimes','in:active,retired,all'],
            'page'=>['sometimes','integer','min:1','max:10000'],
            'per_page'=>['sometimes','integer','min:10','max:100'],
        ]);
        $q=trim($input['q']??'');$this->text($q,'q',120);
        $result=$this->media->list($q,$input['status']??'active',(int)($input['page']??1),(int)($input['per_page']??25));
        return response()->json($result+['limits'=>$limits->resource(),'capabilities'=>['can_upload'=>Gate::allows('kern.upload-media'),'can_retire'=>Gate::allows('kern.retire-media')]]);
    }

    public function limits(): JsonResponse
    {
        Gate::authorize('kern.view-media');
        return response()->json($this->uploadLimits()->resource());
    }

    public function upload(Request $request,ImageProcessor $processor): JsonResponse
    {
        Gate::authorize('kern.upload-media');
        $limits=$this->uploadLimits();
        $input=$request->validate([
            'file'=>['required','file','max:'.(int)ceil($limits->maxUploadBytes/1024)],
            'title'=>['required','string','max:200'],
            'default_alt'=>['sometimes','nullable','string','max:500'],
        ]);
        $title=$input['title'];$alt=$input['default_alt']??'';
        $this->text($title,'title',200);$this->text($alt,'default_alt',500);
        $size=$input['file']->getSize();
        if (!is_int($size)||$size<1||$size>$limits->maxUploadBytes) throw ValidationException::withMessages(['file'=>'Image must be at most '.$limits->maxUploadBytes.' bytes.']);
        $path=$input['file']->getRealPath();
        if (!is_string($path)||!$input['file']->isValid()) throw ValidationException::withMessages(['file'=>'Upload did not complete.']);
        $bytes=file_get_contents($path,false,null,0,$limits->maxUploadBytes+1);
        if (!is_string($bytes)||strlen($bytes)>$limits->maxUploadBytes) throw ValidationException::withMessages(['file'=>'Image must be at most '.$limits->maxUploadBytes.' bytes.']);
        $processed=$processor->process($bytes);
        $result=$this->media->import($processed,$title,$alt,(int)$request->user()->id);
        return response()->json($result['item'],$result['created']?201:200);
    }

    public function show(string $id): JsonResponse
    {
        Gate::authorize('kern.view-media');
        return response()->json($this->media->show($this->mediaId($id)));
    }

    public function retire(string $id,Request $request): JsonResponse
    {
        Gate::authorize('kern.retire-media');
        return response()->json($this->media->retire($this->mediaId($id),(int)$request->user()->id));
    }

    /** Authorized same-origin editor delivery; public release is separate. */
    public function image(string $original,string $sha,string $extension): Response
    {
        Gate::authorize('kern.view-media');
        $result=$this->media->readRendition($original,$sha,$extension);
        abort_if(!$result,404);
        return response($result['bytes'],200,[
            'Content-Type'=>$result['mime'],'Content-Length'=>(string)strlen($result['bytes']),
            'X-Content-Type-Options'=>'nosniff','Content-Security-Policy'=>"default-src 'none'; sandbox",
            'Cache-Control'=>'private, no-store',
        ]);
    }

    private function uploadLimits(): MediaLimits
    {
        try { return MediaLimits::configured(); }
        catch (InvalidArgumentException) { abort(503,'Media upload limits are misconfigured.'); }
    }

    private function mediaId(string $id): int
    {
        abort_unless(preg_match('/^[1-9][0-9]{0,15}$/D',$id)&&($n=(int)$id)<=9007199254740991,404);
        return $n;
    }

    private function text(string $value,string $key,int $max): void
    {
        if (!mb_check_encoding($value,'UTF-8')||strlen($value)>$max||preg_match('/[\x00-\x1F\x7F]/',$value)) throw ValidationException::withMessages([$key=>'Invalid text.']);
    }
}
