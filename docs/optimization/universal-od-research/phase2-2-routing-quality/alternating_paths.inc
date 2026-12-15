struct Branch {double key=INFINITY, m=0, t=0, entry=INFINITY;int link=-1;};

// Join two legal shortest-path trees at every directed state. Store the first
// interior occupancy relative to each prefix/suffix, including partial ends.
// This generator supplies an upper bound only; it never certifies optimality.
extern "C" __declspec(dllexport) int corridors(const Limits* lim,const int* offsets,const int* next,
    const int* reverse,const int* prev,const unsigned char* mask,const double* meters,const double* dt,
    const double* prefixWeight,const double* suffixWeight,const double* firstInside,const long long* toNode,
    double release,int* output) {
    const auto& c=*lim;using Item=std::pair<double,int>;
    std::vector<Branch> prefix(c.size),suffix(c.size);
    for(bool back:{false,true}){
        auto& tree=back?suffix:prefix;
        const int* adj=back?prev:next;const int* off=back?reverse:offsets;
        const double* weight=back?suffixWeight:prefixWeight;
        std::priority_queue<Item,std::vector<Item>,std::greater<Item>> pq;
        if(back){
            for(int k=off[c.goal];k<off[c.goal+1];++k){
                int j=adj[k];if(!mask[j])continue;
                tree[j]={0,c.lastM,c.lastS,firstInside[c.size+1]<0?INFINITY:firstInside[c.size+1]*c.lastS,-1};
                pq.emplace(0,j);
            }
        }else{
            tree[c.start]={0,c.firstM,c.firstS,firstInside[c.size]<0?INFINITY:firstInside[c.size]*c.firstS,-1};
            pq.emplace(0,c.start);
        }
        while(!pq.empty()){
            auto [key,i]=pq.top();pq.pop();auto row=tree[i];
            if(key!=row.key)continue;
            for(int k=off[i];k<off[i+1];++k){
                int j=adj[k];if(!mask[j])continue;
                int edge=back?i:j;
                double value=key+weight[edge/2];
                if(value>=tree[j].key)continue;
                double t=dt[edge/2], hit=firstInside[edge]<0?INFINITY:firstInside[edge]*t;
                double entry=back?std::min(hit,t+row.entry):std::min(row.entry,row.t+hit);
                tree[j]={value,row.m+meters[edge/2],row.t+t,entry,i};
                pq.emplace(value,j);
            }
        }
    }
    std::vector<Item> joins;
    for(int i=0;i<c.size;++i){
        const auto &a=prefix[i],&b=suffix[i];
        if(!std::isfinite(a.key)||!std::isfinite(b.key))continue;
        double m=a.m+b.m;
        if(m>=c.upper || m>c.cap || a.t+b.t>c.deadline || std::min(a.entry,a.t+b.entry)<release)continue;
        joins.emplace_back(m,i);
    }
    std::sort(joins.begin(),joins.end());
    std::vector<int> seen(c.size,-1);
    int attempt=0;
    for(auto [total,via]:joins){
        ++attempt;int n=0;bool cyclic=false;
        for(int j=via;j!=c.start;j=prefix[j].link){output[n++]=j;seen[j]=attempt;}
        std::reverse(output,output+n);
        seen[c.start]=attempt;
        for(int j=suffix[via].link;j>=0;j=suffix[j].link){
            if(seen[j]==attempt || n>=c.size){cyclic=true;break;}
            seen[j]=attempt;output[n++]=j;
        }
        if(!cyclic){
            std::unordered_set<long long> vertices{toNode[c.start]};
            for(int i=0;i<n;++i)if(!vertices.insert(toNode[output[i]]).second){cyclic=true;break;}
            if(!cyclic)return n;
        }
    }
    return -1;
}

